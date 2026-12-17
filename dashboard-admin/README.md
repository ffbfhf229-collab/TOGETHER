# TOGETHER Admin for Windows

Double-click `04_APP/dashboard-admin/dist/dashboard.exe`. Keep the entire `dist` folder together: the executable needs its sibling Chromium files and `resources` folder. This is a real packaged application, not a shortcut or development server.

## Connection and first use

On this computer the build remembers only the location of `04_APP`. No password, database credential, session key or certificate is embedded. The application reads the existing `together-admin/.env.local` and shared `.env.local` at runtime. If the project moves, choose **Dashboard → Connection settings → Choose local project**.

The built Next.js console runs automatically in an isolated Node utility process. Its HTTPS transport uses a private, randomly named Windows pipe, with TLS verified against a fresh certificate delivered directly by the owned child process. No TCP port or certificate installation is needed. This also avoids antivirus replacement of browser HTTPS certificates. The window uses the internal origin `https://dashboard.together.local`, handled exclusively inside this application; it is not a public website. Hosted connections retain normal HTTPS verification.

The local database remains a separate service. An existing embedded PostgreSQL cluster can be started automatically; the application does not initialize, migrate or delete it. Shared PostgreSQL stays running after closing the window so the member application is not disrupted. Owner cookies remain Secure, HttpOnly and SameSite Strict in an isolated in-memory Chromium cookie store, with the private transport forwarding them to the same backend.

The owner must already be provisioned with a strong password and two-factor authentication. Production rules cannot be disabled by this executable. If the existing development owner still needs security setup, run these once from `04_APP`:

```powershell
npm run admin:owner -- set-password
npm run admin:owner -- enable-2fa
```

These commands prompt locally; no password is supplied in this file. Then double-click the executable and sign in with that password and your authenticator code. No terminal is needed for subsequent launches. If PostgreSQL or configuration is unavailable, the application shows a connection screen with Retry and setup instructions.

For a centrally hosted console, use **Connection settings → Connect to a hosted dashboard** and enter its HTTPS origin. It uses the same server-side owner authentication. The executable does not replace a production backend. It never bundles customer data or secrets. Remote mode needs a functioning hosted admin deployment and network access.

## Rebuild

From `04_APP`, install packages once if necessary:

```powershell
npm ci
npm --prefix dashboard-admin ci
```

Rebuild after source changes with one command:

```powershell
npm --prefix dashboard-admin run package:win
```

This builds the existing `together-admin` frontend/server, copies its traced production dependencies and public assets, exports the admin icon and packages Electron. The source remains in `together-admin`; `dashboard-admin` is only the desktop host. Output is `dashboard-admin/dist/dashboard.exe`.

The binary is unsigned unless signing credentials are supplied to electron-builder by the release owner. No signing certificate is included. Closing the last window stops the owned Next.js utility process and clears the in-memory browser session. Launching twice focuses the first window. Administrative actions, sessions, MFA, audit logs, origin checks and rate limits remain the backend's responsibility.

## If the console does not start

The window shows the step that failed and a short error code. For the full error, start `TOGETHER-ADMIN.exe` with the environment variable `DASHBOARD_DIAGNOSTICS=1`. The server's error output is then added to `server-diagnostics.log` in the app profile folder (`%APPDATA%\TOGETHER-ADMIN`). Without the variable nothing is written. The file is for troubleshooting on this computer: check it before you share it.

## Choice of desktop host

Electron reuses the established desktop stack and runs the existing Node/Next.js server directly through `utilityProcess`. Tauri would add Rust/WebView2 tooling and a separate Node sidecar for this server-rendered application. Electron therefore introduces less integration complexity here. The renderer is sandboxed, has no Node integration, and its limited connection IPC only accepts the packaged connection page. Webview attachment and new windows are blocked; remote and local dashboard pages cannot invoke connection configuration handlers.
