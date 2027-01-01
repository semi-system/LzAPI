# LzAPI

Thư viện Zalo không chính thức cho Node. Thư viện nói chuyện với Zalo như một ứng dụng máy tính: tin nhắn, nhóm, tệp, cuộc gọi, trò chuyện mã hóa đầu cuối và lấy tin cũ từ điện thoại. [English](README.md)

```ts
import { Zalo } from "lzapi";
import { writeFile } from "node:fs/promises";

const zalo = await Zalo.loginWithQR({
  onCode: ({ png }) => writeFile("code.png", png), // quét bằng ứng dụng Zalo
});

zalo.on("message", async (message) => {
  if (message.outgoing || message.content.kind !== "text") return;
  await zalo.messages.reply(message, `Bạn vừa nói: ${message.content.text}`);
});
await zalo.connect();
```

> **Đã thử với Zalo thật ngày 31/12/2026:** đăng nhập bằng mã QR, đọc dữ liệu, gửi mọi loại tin và tệp, bình chọn, ghi chú, nhắc hẹn, ghim và cài đặt. **Chưa thử:** gọi điện, trò chuyện mã hóa, lấy tin cũ từ điện thoại, đăng nhập bằng mật khẩu, thay đổi bạn bè và thành viên nhóm, và phần lớn `business`. Code viết theo [Semlz](https://github.com/semi-system/semlz), một ứng dụng đang chạy được với Zalo, và được kiểm tra bằng máy chủ giả của Semlz. Tài liệu của mỗi API ghi rõ Semlz đã thấy API đó chạy thật hay chưa.
>
> Zalo không hỗ trợ các ứng dụng kiểu này. Giao thức có thể đổi bất cứ lúc nào, và **tài khoản có thể bị khóa**. Hãy thử bằng tài khoản mà bạn không tiếc.

## Cần gì

Node 22.15 trở lên. Dùng được cả `import` lẫn `require`, không chạy trong trình duyệt. Gói chưa có trên npm: chạy `npm install && npm pack` rồi cài tệp vừa tạo ra.

## Những điều nên biết

- **Phiên đăng nhập:** `zalo.exportSession()` trả về JSON, `Zalo.resume(...)` dùng lại nó. Ai có JSON này là có tài khoản của bạn, nên hãy giữ như mật khẩu. Thư viện không tự ghi ra đĩa.
- **ID luôn là chuỗi**, vì nhiều ID dài hơn mức số của JavaScript giữ được chính xác.
- **Không tự gửi lại:** lỗi có mã `no-reply` nghĩa là yêu cầu có thể đã được thực hiện. Hãy kiểm tra trước khi gửi lại.
- **Không tự lộ trạng thái:** "đã xem", "đang gõ", "đang online" và chuông cuộc gọi chỉ được báo đi khi bạn gọi hàm.
- **Tin cũ:** sự kiện `old-message` là tin máy chủ còn giữ khi thiết bị kết nối lần đầu. Bot không nên trả lời các tin này.
- **Cần kết nối trước:** gửi tệp, tin thoại, gọi điện, lấy tin cũ và trò chuyện mã hóa đều cần gọi `connect()` trước.
- **Cuộc gọi:** thư viện nhận và trả âm thanh Opus, hình H.264. Việc nén và giải nén do bạn lo.

## Có những gì

`messages`, `media`, `friends`, `groups`, `boards` (bình chọn, ghi chú, nhắc hẹn, ghim), `conversations`, `profile`, `stickers`, `quickMessages`, `calls`, `encrypted`, `history`, `business` (trả lời tự động, danh mục, thẻ ngân hàng) và `zalo.call(tên, tham số)` để gọi thẳng bất kỳ API nào trong 315 API, có kiểu TypeScript.

Hướng dẫn chi tiết nằm trong [README.md](README.md) (tiếng Anh).

## Giấy phép

[Apache License 2.0](LICENSE). Dự án không liên quan đến VNG hay Zalo: xem [NOTICE](NOTICE).
