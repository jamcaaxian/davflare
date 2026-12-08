/**
 * Error contract.
 *
 * Every `/api/*` error carries a stable `code` and a human-readable `message`. The body format is
 * negotiated: requests whose `Accept` header includes `application/json` (the web app) get
 * `ApiErrorBody`; everything else (curl, davflare-cli, scripts) gets the message as `text/plain`,
 * exactly like the legacy implementation. Status codes are part of the contract in both cases.
 */
export interface ApiErrorBody {
  error: { code: ApiErrorCode | (string & {}); message: string }
}

export type ApiErrorCode =
  | "bad_request"
  | "invalid_path"
  | "missing_path"
  | "internal_path"
  | "is_directory"
  | "not_a_directory"
  | "unauthorized"
  | "invalid_credentials"
  | "forbidden"
  | "csrf"
  | "read_only"
  | "outside_root"
  | "not_found"
  | "conflict"
  | "gone"
  | "precondition_failed"
  | "payload_too_large"
  | "too_many_objects"
  | "rate_limited"
  | "feature_disabled"
  | "not_implemented"
  | "client_closed_request"
  | "internal"
