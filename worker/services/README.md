Business logic per domain (docs/architecture.md §3.4). Services take explicit inputs
(`Storage`, `Env`, principal-derived limits) and return data or throw `HttpError`; routes, WebDAV and
MCP all call the same functions. One folder per domain:

files · uploads · trash · archive · shares · collect · images · sites · thumbs · photos · agents · setup · passkeys
