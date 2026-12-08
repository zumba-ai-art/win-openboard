//! The rules for evidence: the links and file paths on a work item that show the work was done, such
//! as a pull request. The store keeps them as text and never reads what they point at.

use crate::error::CoreError;

pub(crate) const MAX_LENGTH: usize = 2000;

/// A link or path as stored: one line, without surrounding space or the quotes Windows adds to a
/// copied path.
pub(crate) fn clean(target: &str) -> Result<String, CoreError> {
    let mut text = target.trim();
    if let Some(inner) = text.strip_prefix('"').and_then(|rest| rest.strip_suffix('"')) {
        text = inner.trim();
    }
    if text.is_empty() {
        return Err(CoreError::invalid("Evidence needs a link or a file path."));
    }
    if text.chars().any(char::is_control) {
        return Err(CoreError::invalid("Evidence is one link or file path on one line."));
    }
    if text.chars().count() > MAX_LENGTH {
        return Err(CoreError::invalid(format!("Evidence is at most {MAX_LENGTH} characters.")));
    }
    Ok(text.to_string())
}

/// Whether the app may open this in the browser. Everything else, file paths above all, is only ever
/// copied: opening a stored path could run a program. Quotes and spaces are refused so a link can't
/// pass extra arguments to the browser.
pub fn is_web_link(target: &str) -> bool {
    let lower = target.to_ascii_lowercase();
    let Some(rest) = lower.strip_prefix("https://").or_else(|| lower.strip_prefix("http://")) else {
        return false;
    };
    !rest.is_empty()
        && !rest.starts_with(['/', '?', '#'])
        && !target.chars().any(|c| c == '"' || c.is_whitespace() || c.is_control())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evidence_is_one_line_of_text() {
        assert_eq!(clean("  https://github.com/a/b/pull/46 ").unwrap(), "https://github.com/a/b/pull/46");
        // Windows' "Copy as path" puts quotes around it.
        assert_eq!(clean(r#""C:\proof\run, final.log""#).unwrap(), r"C:\proof\run, final.log");
        for bad in ["", "   ", "\"\"", "a\nb", "a\tb"] {
            assert!(clean(bad).is_err(), "{bad:?}");
        }
        assert!(clean(&"x".repeat(MAX_LENGTH + 1)).is_err());
    }

    #[test]
    fn only_http_and_https_are_web_links() {
        for link in ["http://example.com", "https://example.com/a?b=1&c=2", "HTTPS://EXAMPLE.COM"] {
            assert!(is_web_link(link), "{link}");
        }
        for other in [
            r"C:\Windows\System32\cmd.exe",
            r"\\server\share\run.exe",
            "file:///C:/x.exe",
            "javascript:alert(1)",
            "ms-settings:display",
            "https://",
            "https:///path",
            "https://a.com\nb",
            "https://a.com b",
            "https://a.com/\"--flag",
            "example.com",
            "",
        ] {
            assert!(!is_web_link(other), "{other:?}");
        }
    }
}
