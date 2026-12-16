// ERD §15.16 — page titles for bare links in Markdown notes.
//
// A note keeps exactly the URL the user typed; only the rendered view
// shows the page title instead. The webview can't read other origins
// (no CORS), so the desktop shell fetches the page here and returns
// nothing but the title.
//
// Where a title comes from:
//
//   - A site entry in `link_title_sites.json`, for single-page apps
//     whose HTML is an empty shell. Their `<title>` is the app's name,
//     never the page's, so the title is read from a JSON endpoint on
//     the same origin instead.
//   - Otherwise the page's `og:title`, then its `<title>`.
//
// Requests carry no cookies or credentials. A page behind a login
// therefore yields no title and the frontend keeps showing the URL.
//
// Site entry fields (all required):
//
//   name   Human-readable label, for people reading the file.
//   hosts  Exact hostnames, lowercase, e.g. "example.com".
//   page   Path template of the page URL. `{name}` matches one whole
//          path segment made of URL-safe characters; other segments
//          must match literally. Query and fragment are ignored.
//   api    Path (and optional query) of the JSON endpoint on the same
//          origin, using the captures from `page`.
//   title  JSON Pointer (RFC 6901) to the title string in the response.
//
// Test an entry against the live site:
//
//   DAYRAIL_LINK_TITLE_URL='https://…' cargo test --lib \
//     live_link_title -- --ignored --nocapture

use std::net::IpAddr;
use std::sync::OnceLock;
use std::time::Duration;

use oauth2::reqwest;
use reqwest::header::{ACCEPT, CONTENT_TYPE};
use serde::Deserialize;
use url::{Host, Url};

const SITES_JSON: &str = include_str!("link_title_sites.json");

/// Most pages put `og:title` / `<title>` in the first few KB, but
/// some inline large scripts ahead of them. Reading stops earlier at
/// `</head>`.
const MAX_HTML_BYTES: usize = 512 * 1024;
const MAX_JSON_BYTES: usize = 256 * 1024;
const MAX_TITLE_CHARS: usize = 200;
const MAX_REDIRECTS: usize = 5;
/// Looks like Safari (the webview's own engine): some sites serve a
/// script-only shell, with no title, to clients that don't.
const USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) \
    AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

#[derive(Debug, Deserialize)]
struct SiteFile {
    sites: Vec<Site>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Site {
    #[allow(dead_code)] // documentation for people editing the JSON
    name: String,
    hosts: Vec<String>,
    page: String,
    api: String,
    title: String,
}

fn sites() -> &'static [Site] {
    static SITES: OnceLock<Vec<Site>> = OnceLock::new();
    SITES.get_or_init(|| match serde_json::from_str::<SiteFile>(SITES_JSON) {
        // `sites_file_is_valid` keeps broken entries out of a build;
        // this filter only guards against that test being skipped.
        Ok(file) => file
            .sites
            .into_iter()
            .filter(|site| validate_site(site).is_ok())
            .collect(),
        Err(err) => {
            eprintln!("[link-title] link_title_sites.json: {err}");
            Vec::new()
        }
    })
}

fn validate_site(site: &Site) -> Result<(), String> {
    if site.hosts.is_empty() {
        return Err("hosts is empty".into());
    }
    for host in &site.hosts {
        let valid = !host.is_empty()
            && host
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'.');
        if !valid {
            return Err(format!("host {host:?} must be a bare lowercase hostname"));
        }
    }
    if !site.page.starts_with('/') {
        return Err("page must start with /".into());
    }
    if !site.api.starts_with('/') || site.api.starts_with("//") {
        return Err("api must be a path on the same origin (start with a single /)".into());
    }
    if !site.title.starts_with('/') {
        return Err("title must be a JSON Pointer (start with /)".into());
    }
    let captures: Vec<&str> = site.page.split('/').filter_map(capture_name).collect();
    for name in placeholders(&site.api) {
        if !captures.contains(&name) {
            return Err(format!("api uses {{{name}}}, which page does not capture"));
        }
    }
    Ok(())
}

fn capture_name(segment: &str) -> Option<&str> {
    segment.strip_prefix('{')?.strip_suffix('}')
}

fn placeholders(template: &str) -> Vec<&str> {
    template
        .split('{')
        .skip(1)
        .filter_map(|rest| rest.split_once('}').map(|(name, _)| name))
        .collect()
}

/// Bytes a captured segment may contain. Keeps captures from adding
/// path segments or query parameters when filled into `api`.
fn is_capture_byte(b: u8) -> bool {
    b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~' | b'%')
}

/// Match `path` against a `page` template; returns the captures.
fn match_page<'a>(template: &'a str, path: &'a str) -> Option<Vec<(&'a str, &'a str)>> {
    let path = match path.strip_suffix('/') {
        Some(trimmed) if !trimmed.is_empty() => trimmed,
        _ => path,
    };
    let mut template_segments = template.split('/');
    let mut path_segments = path.split('/');
    let mut captures = Vec::new();
    loop {
        match (template_segments.next(), path_segments.next()) {
            (None, None) => return Some(captures),
            (Some(expected), Some(actual)) => match capture_name(expected) {
                Some(name) => {
                    if actual.is_empty() || !actual.bytes().all(is_capture_byte) {
                        return None;
                    }
                    captures.push((name, actual));
                }
                None if expected == actual => {}
                None => return None,
            },
            _ => return None,
        }
    }
}

/// The JSON endpoint and title pointer for `url`, when a site entry
/// covers it.
fn site_endpoint(url: &Url) -> Option<(Url, &'static str)> {
    let host = url.host_str()?;
    sites().iter().find_map(|site| {
        if !site.hosts.iter().any(|h| h == host) {
            return None;
        }
        let captures = match_page(&site.page, url.path())?;
        let mut api = site.api.clone();
        for (name, value) in captures {
            api = api.replace(&format!("{{{name}}}"), value);
        }
        let endpoint = url.join(&api).ok()?;
        (endpoint.origin() == url.origin()).then_some((endpoint, site.title.as_str()))
    })
}

/// Rendering a note must not poke services on this machine.
fn is_loopback(url: &Url) -> bool {
    match url.host() {
        Some(Host::Domain(domain)) => domain == "localhost" || domain.ends_with(".localhost"),
        Some(Host::Ipv4(ip)) => IpAddr::V4(ip).is_loopback() || ip.is_unspecified(),
        Some(Host::Ipv6(ip)) => IpAddr::V6(ip).is_loopback() || ip.is_unspecified(),
        None => true,
    }
}

fn http_client() -> Result<&'static reqwest::Client, String> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    if let Some(client) = CLIENT.get() {
        return Ok(client);
    }
    let redirects = reqwest::redirect::Policy::custom(|attempt| {
        if attempt.previous().len() >= MAX_REDIRECTS {
            attempt.error("too many redirects")
        } else if is_loopback(attempt.url()) {
            attempt.stop()
        } else {
            attempt.follow()
        }
    });
    let client = reqwest::ClientBuilder::new()
        .user_agent(USER_AGENT)
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(8))
        .redirect(redirects)
        .build()
        .map_err(|e| format!("http client init: {e}"))?;
    Ok(CLIENT.get_or_init(|| client))
}

/// Resolve the title to show for a bare link. `Ok(None)` means the
/// page has no usable title (or can't be reached); the frontend keeps
/// showing the URL either way.
#[tauri::command]
pub async fn resolve_link_title(url: String) -> Result<Option<String>, String> {
    let url = Url::parse(url.trim()).map_err(|e| format!("bad url: {e}"))?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(format!("no titles for {} links", url.scheme()));
    }
    if is_loopback(&url) {
        return Ok(None);
    }
    let client = http_client()?;
    match site_endpoint(&url) {
        Some((endpoint, pointer)) => json_title(client, endpoint, pointer).await,
        None => html_title(client, url).await,
    }
}

async fn json_title(
    client: &reqwest::Client,
    endpoint: Url,
    pointer: &str,
) -> Result<Option<String>, String> {
    let response = client
        .get(endpoint)
        .header(ACCEPT, "application/json")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Ok(None);
    }
    let body = read_capped(response, MAX_JSON_BYTES, false).await?;
    let Ok(value) = serde_json::from_slice::<serde_json::Value>(&body) else {
        return Ok(None);
    };
    Ok(value
        .pointer(pointer)
        .and_then(|v| v.as_str())
        .and_then(clean_title))
}

async fn html_title(client: &reqwest::Client, url: Url) -> Result<Option<String>, String> {
    let response = client
        .get(url)
        .header(ACCEPT, "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1")
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Ok(None);
    }
    let content_type = response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !content_type.is_empty() && !content_type.contains("html") {
        return Ok(None);
    }
    let body = read_capped(response, MAX_HTML_BYTES, true).await?;
    let html = decode_html(&body, charset_label(&content_type));
    Ok(extract_html_title(&html))
}

async fn read_capped(
    mut response: reqwest::Response,
    cap: usize,
    stop_at_head_end: bool,
) -> Result<Vec<u8>, String> {
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        // Re-scan a few bytes before the new chunk so a `</head`
        // split across two chunks is still found.
        let scan_from = body.len().saturating_sub(6);
        body.extend_from_slice(&chunk);
        if body.len() >= cap {
            body.truncate(cap);
            break;
        }
        if stop_at_head_end && find_ci(&body[scan_from..], b"</head").is_some() {
            break;
        }
    }
    Ok(body)
}

fn find_ci(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    haystack
        .windows(needle.len())
        .position(|window| window.eq_ignore_ascii_case(needle))
}

/// The value after the first `charset=` in `text`: a Content-Type
/// header, or the top of a page (`<meta charset="gbk">` and the
/// `http-equiv` form both contain it).
fn charset_label(text: &str) -> Option<&str> {
    let (_, rest) = text.split_once("charset")?;
    let rest = rest.trim_start().strip_prefix('=')?.trim_start();
    let rest = rest.trim_start_matches(|c| c == '"' || c == '\'');
    let end = rest
        .find(|c: char| !(c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | ':')))
        .unwrap_or(rest.len());
    (end > 0).then_some(&rest[..end])
}

/// Decode with the header charset, else one declared near the top of
/// the page, else UTF-8.
fn decode_html(bytes: &[u8], header_charset: Option<&str>) -> String {
    let sniffed;
    let label = match header_charset {
        Some(label) => Some(label),
        None => {
            let head = &bytes[..bytes.len().min(2048)];
            sniffed = String::from_utf8_lossy(head).to_ascii_lowercase();
            charset_label(&sniffed)
        }
    };
    let encoding = label
        .and_then(|l| encoding_rs::Encoding::for_label(l.as_bytes()))
        .unwrap_or(encoding_rs::UTF_8);
    encoding.decode(bytes).0.into_owned()
}

/// `og:title`, else `<title>`, from the page's `<head>`.
fn extract_html_title(html: &str) -> Option<String> {
    // ASCII lowercasing keeps byte offsets valid for the original.
    let lower = html.to_ascii_lowercase();
    let head_end = lower.find("</head").unwrap_or(lower.len());
    let (html, lower) = (&html[..head_end], &lower[..head_end]);
    og_title(html, lower).or_else(|| title_element(html, lower))
}

fn og_title(html: &str, lower: &str) -> Option<String> {
    let mut from = 0;
    while let Some(offset) = lower[from..].find("<meta") {
        let start = from + offset + "<meta".len();
        let end = start + lower[start..].find('>')?;
        from = end;
        let attrs = parse_attributes(&html[start..end]);
        let is_og_title = attrs.iter().any(|(name, value)| {
            (name == "property" || name == "name") && value.eq_ignore_ascii_case("og:title")
        });
        if !is_og_title {
            continue;
        }
        let content = attrs.iter().find(|(name, _)| name == "content");
        if let Some(title) = content.and_then(|(_, value)| clean_title(&decode_entities(value))) {
            return Some(title);
        }
    }
    None
}

fn title_element(html: &str, lower: &str) -> Option<String> {
    let mut from = 0;
    loop {
        let open = from + lower[from..].find("<title")?;
        let after = open + "<title".len();
        from = after;
        // Skip look-alikes such as `<titlebar>`.
        if !lower[after..].starts_with(|c: char| c == '>' || c.is_ascii_whitespace()) {
            continue;
        }
        let content_start = after + lower[after..].find('>')? + 1;
        let content_end = content_start + lower[content_start..].find("</title")?;
        return clean_title(&decode_entities(&html[content_start..content_end]));
    }
}

/// Attributes of a tag body such as ` property="og:title" content='x'`.
/// Names come back lowercase; values are raw (entities not decoded).
fn parse_attributes(tag: &str) -> Vec<(String, String)> {
    let mut attrs = Vec::new();
    let mut rest = tag;
    loop {
        rest = rest.trim_start_matches(|c: char| c.is_ascii_whitespace() || c == '/');
        if rest.is_empty() {
            return attrs;
        }
        let name_end = rest
            .find(|c: char| c.is_ascii_whitespace() || c == '=' || c == '/')
            .unwrap_or(rest.len());
        let name = rest[..name_end].to_ascii_lowercase();
        rest = rest[name_end..].trim_start();
        let mut value = String::new();
        if let Some(after_eq) = rest.strip_prefix('=') {
            let after_eq = after_eq.trim_start();
            let (raw, remaining) = match after_eq.chars().next() {
                Some(quote @ ('"' | '\'')) => {
                    let body = &after_eq[1..];
                    match body.find(quote) {
                        Some(close) => (&body[..close], &body[close + 1..]),
                        None => (body, ""),
                    }
                }
                _ => {
                    let end = after_eq
                        .find(|c: char| c.is_ascii_whitespace())
                        .unwrap_or(after_eq.len());
                    (&after_eq[..end], &after_eq[end..])
                }
            };
            value = raw.to_string();
            rest = remaining;
        }
        if name.is_empty() {
            // A stray character (e.g. an unmatched quote); skip it.
            rest = rest.get(1..).unwrap_or("");
        } else {
            attrs.push((name, value));
        }
    }
}

fn decode_entities(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        rest = &rest[amp..];
        let decoded = rest
            .find(';')
            .filter(|&semi| semi <= 10)
            .and_then(|semi| decode_entity(&rest[1..semi]).map(|c| (c, semi)));
        match decoded {
            Some((c, semi)) => {
                out.push(c);
                rest = &rest[semi + 1..];
            }
            None => {
                out.push('&');
                rest = &rest[1..];
            }
        }
    }
    out.push_str(rest);
    out
}

fn decode_entity(name: &str) -> Option<char> {
    let code = if let Some(hex) = name.strip_prefix("#x").or_else(|| name.strip_prefix("#X")) {
        u32::from_str_radix(hex, 16).ok()?
    } else if let Some(dec) = name.strip_prefix('#') {
        dec.parse().ok()?
    } else {
        return match name {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "nbsp" => Some(' '),
            _ => None,
        };
    };
    char::from_u32(code)
}

/// Collapse whitespace, cap the length; `None` when nothing is left.
fn clean_title(raw: &str) -> Option<String> {
    let collapsed = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() {
        return None;
    }
    if collapsed.chars().count() <= MAX_TITLE_CHARS {
        return Some(collapsed);
    }
    let mut truncated: String = collapsed.chars().take(MAX_TITLE_CHARS - 1).collect();
    truncated.push('…');
    Some(truncated)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sites_file_is_valid() {
        let file: SiteFile =
            serde_json::from_str(SITES_JSON).expect("link_title_sites.json parses");
        assert!(!file.sites.is_empty());
        for site in &file.sites {
            validate_site(site).unwrap_or_else(|e| panic!("{}: {e}", site.name));
        }
        assert_eq!(sites().len(), file.sites.len());
    }

    fn site(page: &str, api: &str) -> Site {
        Site {
            name: "test".into(),
            hosts: vec!["example.com".into()],
            page: page.into(),
            api: api.into(),
            title: "/title".into(),
        }
    }

    #[test]
    fn validation_rejects_bad_entries() {
        assert!(validate_site(&site("/p/{id}", "/api/{id}")).is_ok());
        assert!(validate_site(&site("/p/{id}", "/api/{other}")).is_err());
        assert!(validate_site(&site("/p/{id}", "//evil.example/{id}")).is_err());
        assert!(validate_site(&site("p/{id}", "/api/{id}")).is_err());
        let mut upper = site("/p/{id}", "/api/{id}");
        upper.hosts = vec!["Example.com".into()];
        assert!(validate_site(&upper).is_err());
    }

    #[test]
    fn page_templates_match_whole_segments() {
        assert_eq!(
            match_page("/web/view/{id}", "/web/view/abc123"),
            Some(vec![("id", "abc123")])
        );
        assert_eq!(
            match_page("/web/view/{id}", "/web/view/abc123/"),
            Some(vec![("id", "abc123")])
        );
        assert_eq!(match_page("/web/view/{id}", "/web/view/"), None);
        assert_eq!(match_page("/web/view/{id}", "/web/view/a/b"), None);
        assert_eq!(match_page("/web/view/{id}", "/web/edit/abc"), None);
        assert_eq!(match_page("/web/view/{id}", "/web/view/a&b=c"), None);
    }

    #[test]
    fn hub_links_use_the_view_endpoint() {
        let url = Url::parse(
            "https://artifact-hub.bytedance.net/web/view/abc123?path=index.html%23collections",
        )
        .unwrap();
        let (endpoint, pointer) = site_endpoint(&url).expect("hub entry matches");
        assert_eq!(
            endpoint.as_str(),
            "https://artifact-hub.bytedance.net/web/api/view/abc123"
        );
        assert_eq!(pointer, "/artifact/title");

        let other_host = Url::parse("https://example.com/web/view/abc123").unwrap();
        assert!(site_endpoint(&other_host).is_none());
    }

    #[test]
    fn loopback_hosts_are_skipped() {
        for url in [
            "http://localhost:5173/x",
            "http://app.localhost/",
            "http://127.0.0.1/",
            "http://[::1]/",
            "http://0.0.0.0/",
        ] {
            assert!(is_loopback(&Url::parse(url).unwrap()), "{url}");
        }
        assert!(!is_loopback(&Url::parse("https://10.0.0.8/").unwrap()));
        assert!(!is_loopback(&Url::parse("https://example.com/").unwrap()));
    }

    #[test]
    fn og_title_wins_over_title_element() {
        let html = r#"<html><head>
            <title>Site · Page</title>
            <meta content="Page &amp; more" property="og:title">
        </head><body></body></html>"#;
        assert_eq!(extract_html_title(html).as_deref(), Some("Page & more"));
    }

    #[test]
    fn title_element_is_the_fallback() {
        let html = "<html><head><TITLE lang=en>\n  Hello\n   world &#8212; &#x4F60;\n</TITLE></head></html>";
        assert_eq!(
            extract_html_title(html).as_deref(),
            Some("Hello world — 你")
        );
    }

    #[test]
    fn titles_in_the_body_are_ignored() {
        let html = "<html><head></head><body><svg><title>icon</title></svg></body></html>";
        assert_eq!(extract_html_title(html), None);
        let html = "<head><titlebar>x</titlebar><title></title></head>";
        assert_eq!(extract_html_title(html), None);
    }

    #[test]
    fn meta_attributes_parse_with_any_quoting() {
        let attrs = parse_attributes(r#" name='og:title' content="a 'b'" data-x=1 hidden /"#);
        assert_eq!(
            attrs,
            vec![
                ("name".into(), "og:title".into()),
                ("content".into(), "a 'b'".into()),
                ("data-x".into(), "1".into()),
                ("hidden".into(), String::new()),
            ]
        );
    }

    #[test]
    fn unknown_entities_stay_literal() {
        assert_eq!(decode_entities("a &bogus; b & c &lt;"), "a &bogus; b & c <");
    }

    #[test]
    fn long_titles_are_capped() {
        let title = clean_title(&"字".repeat(500)).unwrap();
        assert_eq!(title.chars().count(), MAX_TITLE_CHARS);
        assert!(title.ends_with('…'));
        assert_eq!(clean_title("  \n "), None);
    }

    #[test]
    fn non_utf8_pages_decode_by_charset() {
        let (gbk, _, _) = encoding_rs::GBK.encode("<title>中文标题</title>");
        let page = [b"<head><meta charset=\"gbk\">".as_slice(), &gbk[..]].concat();
        assert_eq!(
            extract_html_title(&decode_html(&page, None)).as_deref(),
            Some("中文标题")
        );
        assert_eq!(
            extract_html_title(&decode_html(&gbk, Some("gb2312"))).as_deref(),
            Some("中文标题")
        );
    }

    #[test]
    fn charset_comes_from_content_type() {
        assert_eq!(charset_label("text/html; charset=\"gbk\""), Some("gbk"));
        assert_eq!(
            charset_label("text/html; charset=utf-8; x=y"),
            Some("utf-8")
        );
        assert_eq!(charset_label("text/html"), None);
    }

    /// Hits the network; run by hand to check a site entry or page.
    #[tokio::test]
    #[ignore]
    async fn live_link_title() {
        let url = std::env::var("DAYRAIL_LINK_TITLE_URL")
            .expect("set DAYRAIL_LINK_TITLE_URL to the page to resolve");
        let title = resolve_link_title(url.clone()).await;
        println!("{url}\n  -> {title:?}");
        assert!(matches!(title, Ok(Some(_))), "no title for {url}");
    }
}
