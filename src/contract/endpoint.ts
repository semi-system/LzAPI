export interface Endpoint {
  /** As the service calls it in its list of addresses. */
  service: string;
  method: "GET" | "POST";
  path: string;
  /** Without parameters: nothing at all, or an empty text. */
  params?: "none" | "empty";
  /** Wants the id of the device. */
  imei?: boolean;
  /** Wants a new number for each request, as text or as a number. */
  clientId?: "text" | "number";
  /** What goes along unless the caller says otherwise. */
  defaults?: Readonly<Record<string, unknown>>;
  /** Places of numbers that may be longer than a number of JavaScript holds. */
  long?: readonly string[];
  /** A POST whose parameters are in the address. */
  inQuery?: boolean;
  /** The field of the form for a file, if it takes one. */
  file?: string;
  /** Where the parameters stand in the form with the file. Otherwise they are in the address. */
  paramField?: string;
  /** Stands beside the parameters. */
  type?: number;
}
