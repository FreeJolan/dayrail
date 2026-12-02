// ERD §15.15 — external links always open in the system browser.
//
// The desktop shell is a single webview window. If it ever navigates
// to an outside page (a link in a note, the context menu's "Open
// Link", a dropped URL), that page replaces the whole app UI and
// there is no back button to return. So outbound URLs never load in
// the webview:
//
//   - `open_external` is the explicit path. The frontend's
//     `ExternalAnchor` calls it on click.
//   - `plugin()` is the safety net for in-place navigation. Its hook
//     cancels any webview navigation to an external URL (a stray bare
//     `<a>`, a dropped URL) and hands that URL to the system browser.
//   - `new_window_handler()` covers requests for a new window, which
//     never reach the navigation hook: the context menu's "Open Link" /
//     "Open Link in New Window" on a `target="_blank"` anchor, a middle
//     click, `window.open`. Without a handler WebKit drops them silently.

use tauri::plugin::{Builder, TauriPlugin};
use tauri::webview::{NewWindowFeatures, NewWindowResponse};
use tauri::{Config, Manager, Runtime};
use url::Url;

/// Schemes handed to the OS. Anything else (`tauri:`, `asset:`,
/// `blob:`, `data:`, `about:`) belongs to the app or the webview
/// itself and is left alone.
const OUTBOUND_SCHEMES: [&str; 4] = ["http", "https", "mailto", "tel"];

/// Host the production frontend is served from on Windows / Android
/// (`http(s)://tauri.localhost`). macOS and Linux use `tauri://localhost`,
/// which the scheme check already treats as internal.
const APP_HOST: &str = "tauri.localhost";

fn is_outbound_scheme(url: &Url) -> bool {
    OUTBOUND_SCHEMES.contains(&url.scheme())
}

/// The Vite dev server URL, which counts as the app's own origin in dev
/// builds only. Release builds serve the frontend from `tauri://`.
fn dev_server_url(config: &Config) -> Option<Url> {
    if tauri::is_dev() {
        config.build.dev_url.clone()
    } else {
        None
    }
}

/// Whether a webview navigation to `url` would leave the app.
/// `dev_url` is the Vite dev server origin, passed only in dev builds.
fn leaves_app(url: &Url, dev_url: Option<&Url>) -> bool {
    if !is_outbound_scheme(url) {
        return false;
    }
    if matches!(url.scheme(), "http" | "https") {
        if url.host_str() == Some(APP_HOST) {
            return false;
        }
        if dev_url.is_some_and(|dev| dev.origin() == url.origin()) {
            return false;
        }
    }
    true
}

/// Open `raw` with the OS default handler (browser, mail client, …).
/// Only http / https / mailto / tel are accepted, so the webview can't
/// use this to launch local files or arbitrary URL-scheme handlers.
fn open_outbound(raw: &str) -> Result<(), String> {
    let url = Url::parse(raw).map_err(|e| format!("invalid url: {e}"))?;
    if !is_outbound_scheme(&url) {
        return Err(format!("unsupported url scheme: {}", url.scheme()));
    }
    // `that_detached` returns as soon as the handler is spawned. The
    // navigation hook runs on the main thread, so it must not wait on
    // the browser.
    open::that_detached(url.as_str()).map_err(|e| format!("failed to open url: {e}"))
}

#[tauri::command]
pub fn open_external(url: String) -> Result<(), String> {
    open_outbound(&url)
}

fn open_or_log(url: &Url) {
    if let Err(err) = open_outbound(url.as_str()) {
        eprintln!("[external-links] {err}");
    }
}

pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("external-links")
        .on_navigation(|webview, url| {
            let dev_url = dev_server_url(webview.config());
            if !leaves_app(url, dev_url.as_ref()) {
                return true;
            }
            open_or_log(url);
            false
        })
        .build()
}

/// New-window handler for the main webview. DayRail is a single-window
/// app, so no request ever opens a webview: outbound URLs go to the
/// system browser and everything else is dropped.
pub fn new_window_handler<R: Runtime>(
    config: &Config,
) -> impl Fn(Url, NewWindowFeatures) -> NewWindowResponse<R> + Send + 'static {
    let dev_url = dev_server_url(config);
    move |url, _features| {
        if leaves_app(&url, dev_url.as_ref()) {
            open_or_log(&url);
        }
        NewWindowResponse::Deny
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn u(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    #[test]
    fn app_origins_stay_in_the_webview() {
        assert!(!leaves_app(&u("tauri://localhost/"), None));
        assert!(!leaves_app(&u("tauri://localhost/tasks?x=1"), None));
        assert!(!leaves_app(&u("http://tauri.localhost/"), None));
        assert!(!leaves_app(&u("https://tauri.localhost/review"), None));
    }

    #[test]
    fn non_outbound_schemes_stay_in_the_webview() {
        assert!(!leaves_app(&u("about:blank"), None));
        assert!(!leaves_app(&u("blob:tauri://localhost/abc"), None));
        assert!(!leaves_app(&u("data:text/plain,hi"), None));
        assert!(!leaves_app(&u("asset://localhost/x.png"), None));
    }

    #[test]
    fn dev_server_origin_is_internal_only_when_given() {
        let dev = u("http://localhost:5173");
        assert!(!leaves_app(&u("http://localhost:5173/tasks"), Some(&dev)));
        // Same host, different port: a different origin.
        assert!(leaves_app(&u("http://localhost:3000/"), Some(&dev)));
        // Release builds pass no dev url, so localhost is external.
        assert!(leaves_app(&u("http://localhost:5173/"), None));
    }

    #[test]
    fn web_and_contact_links_leave_the_app() {
        assert!(leaves_app(&u("https://github.com/FreeJolan/dayrail"), None));
        assert!(leaves_app(&u("http://example.com"), None));
        assert!(leaves_app(&u("mailto:someone@example.com"), None));
        assert!(leaves_app(&u("tel:+123456"), None));
        // Lookalike host must not pass as the app host.
        assert!(leaves_app(&u("https://tauri.localhost.evil.com/"), None));
    }

    #[test]
    fn open_outbound_rejects_other_schemes() {
        assert!(open_outbound("file:///etc/passwd").is_err());
        assert!(open_outbound("javascript:alert(1)").is_err());
        assert!(open_outbound("tauri://localhost/").is_err());
        assert!(open_outbound("not a url").is_err());
    }
}
