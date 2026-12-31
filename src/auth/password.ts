import { SessionKey, randomSalt, sealPassword } from "../crypto/request.ts";
import { ZaloError, malformed } from "../errors.ts";
import { type Loose, numberOf, textOf } from "../json.ts";
import type { HttpClient } from "../net/http.ts";
import type { Session } from "../net/session.ts";
import { SESSION_COOKIE, askSigned, refresh } from "./signed.ts";

/** The server wants letters, the ones it got are wrong, or too old. */
const LETTERS_WRONG = 18023;
const LETTERS = [18029, LETTERS_WRONG, 18027];
/** The official client goes on to the code after this one as well. */
const HAS_A_CODE = 18073;
/** The permission to set a password is wrong, unknown or too old. */
const PERMISSION_OVER = [18052, 18053, 18055];
const TIME_ZONE = "+07:00";

export interface Captcha {
  /** A JPEG with letters. */
  picture: Buffer;
  expiresAt: Date;
  /** Those of the last picture were not right. */
  again: boolean;
}

export interface CaptchaOptions {
  /** The service wants a person to read the letters in a picture. Answer with nothing for another picture. */
  onCaptcha?(captcha: Captcha): Promise<string> | string;
}

export interface PasswordLoginOptions extends CaptchaOptions {
  /** Only Vietnamese numbers, written in any of the usual ways. */
  phone: string;
  password: string;
}

export interface ResetPasswordOptions extends CaptchaOptions {
  phone: string;
  /**
   * The owner of the number has to send the word ZALOPC to 6020, which costs about 1000đ, and to give the code that
   * comes back. `refused` is why the service did not take the last one.
   */
  onCode(refused: ZaloError | undefined): Promise<string> | string;
  /** The new password: 6 to 32 characters, letters together with digits or other signs. */
  onNewPassword(refused: ZaloError | undefined): Promise<string> | string;
}

/** `0900000001`, however it was written. */
export function localPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const rest = digits.startsWith("84") && digits.length >= 11 ? digits.slice(2) : digits.replace(/^0/, "");
  return `0${rest}`;
}

interface Letters {
  token: string;
  answer: string;
}

/** Repeats a request with what was read in pictures, for as long as the service wants that. */
async function withLetters<T>(http: HttpClient, session: Session, options: CaptchaOptions, ask: (letters: Letters) => Promise<T>): Promise<T> {
  let letters: Letters = { token: "", answer: "" };
  while (true) {
    try {
      return await ask(letters);
    } catch (error) {
      if (!(error instanceof ZaloError) || !LETTERS.includes(error.serverCode ?? 0) || !options.onCaptcha) throw error;
      let again = error.serverCode === LETTERS_WRONG;
      let answer = "";
      let token = "";
      while (!answer) {
        const data = await askSigned(http, session, "/api/login/getCaptcha", {
          client_time: Math.floor(Date.now() / 1000),
          imei: session.device.id,
          computer_name: session.profile.computerName,
        });
        const picture = Buffer.from(textOf(data?.captcha_img) ?? "", "base64");
        token = textOf(data?.token) ?? "";
        if (picture.length === 0 || !token) throw malformed("the service gave no picture with letters");
        const seconds = numberOf(data.expiration_time) ?? 60;
        answer = (await options.onCaptcha({ picture, expiresAt: new Date(Date.now() + seconds * 1000), again })).trim();
        again = false;
      }
      letters = { token, answer };
    }
  }
}

/** Refused with `serverCode` 18077, 18036, 18070 or 18071 if only a QR code or a confirmation will do. */
export async function loginWithPassword(http: HttpClient, session: Session, options: PasswordLoginOptions): Promise<Loose> {
  const phone = localPhone(options.phone);
  await withLetters(http, session, options, async (letters) => {
    const salt = randomSalt();
    const body = {
      phone_num: phone,
      iso_country_code: "VN",
      password: sealPassword(phone, session.device.id, salt, options.password),
      salt,
      cptch_token: letters.token,
      cptch_answer: letters.answer,
      make_answer: 0,
      language: "vi",
      logged_uids: null,
      computer_name: session.profile.computerName,
      imei: session.device.id,
    };
    // In the query, the service finds the signature wrong.
    keepCookie(session, await askSigned(http, session, "/api/login/loginByPasswv2", body, "form"));
  });
  return enter(http, session);
}

/** Sets a new password for somebody who has forgotten the old one, and signs in with it. Not tried with a real number yet. */
export async function resetPassword(http: HttpClient, session: Session, options: ResetPasswordOptions): Promise<Loose> {
  const common = {
    imei: session.device.id,
    phone_num: localPhone(options.phone),
    iso_code: "VN",
    computer_name: session.profile.computerName,
    language: "vi",
  };
  await withLetters(http, session, options, async (letters) => {
    const body = { ...common, active_type: 1, context: 2, cptch_token: letters.token || null, cptch_answer: letters.answer || null };
    await askSigned(http, session, "/api/register/verifyPhone", body).catch((error) => {
      if (!(error instanceof ZaloError) || error.serverCode !== HAS_A_CODE) throw error;
    });
  });
  const permission = await askAgain(options.onCode, (code) =>
    askSigned(http, session, "/api/register/validateActiveCode", { ...common, otp_code: code, time_zone: TIME_ZONE, reset_passw: 1, active_type: 3 }),
  );
  if (numberOf(permission?.requireSEQ) === 1) {
    throw new ZaloError("rejected", "a question is to be answered first, which only the official client can do", { serverCode: 18036 });
  }
  const key = new SessionKey(textOf(permission?.enk) ?? "");
  const answer = await askAgain(
    options.onNewPassword,
    (password) => {
      const sealed = key.seal(password);
      return askSigned(http, session, "/api/login/loginByResetPwd", { ...common, passwd: sealed, re_passwd: sealed, time_zone: TIME_ZONE, resetpwd_token: permission.token });
    },
    PERMISSION_OVER,
  );
  keepCookie(session, answer);
  return enter(http, session);
}

async function askAgain(what: (refused: ZaloError | undefined) => Promise<string> | string, ask: (answer: string) => Promise<Loose>, fatal: number[] = []): Promise<Loose> {
  let refused: ZaloError | undefined;
  while (true) {
    const answer = (await what(refused)).trim();
    if (!answer) throw new ZaloError("cancelled", "nothing was typed");
    try {
      return await ask(answer);
    } catch (error) {
      const isNo = error instanceof ZaloError && error.code === "rejected" && error.serverCode !== undefined;
      if (!isNo || fatal.includes(error.serverCode!)) throw error;
      refused = error;
    }
  }
}

function keepCookie(session: Session, data: Loose): void {
  const cookie = textOf(data?.[SESSION_COOKIE]);
  if (cookie) session.cookies.set(SESSION_COOKIE, cookie);
}

function enter(http: HttpClient, session: Session): Promise<Loose> {
  // Accepted, but without a session: something more is wanted that we do not know.
  if (!session.cookies.has(SESSION_COOKIE)) throw new ZaloError("rejected", "accepted, but the service gave no session");
  return refresh(http, session);
}
