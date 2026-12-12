//! How to connect the coding clients (Claude Code, Codex, Antigravity) to `openboard mcp`.
//! The apps show this in Settings. The text lives here so both apps say the same thing and a test
//! can check that what we tell people to paste is valid.

use serde::Serialize;

/// One thing to paste, with what it is.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Snippet {
    pub label: String,
    pub text: String,
}

/// How to connect one coding client.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ClientSetup {
    /// `claude`, `codex`, or `antigravity`.
    pub id: String,
    pub name: String,
    /// Where to do it, in a sentence or two.
    pub intro: String,
    pub snippets: Vec<Snippet>,
    /// How to see that it worked.
    pub check: String,
}

/// The setup for each client. `command` is what starts `openboard`: its full path, or just `openboard`
/// when it is on the PATH.
pub fn setups(command: &str) -> Vec<ClientSetup> {
    let start = format!("{} mcp", shell_word(command));
    // By hand, so "command" comes before "args" (serde_json sorts keys).
    let json = format!(
        "{{\n  \"mcpServers\": {{\n    \"openboard\": {{\n      \"command\": {},\n      \"args\": [\"mcp\"]\n    }}\n  }}\n}}",
        serde_json::Value::from(command)
    );
    let toml = format!("[mcp_servers.openboard]\ncommand = {}\nargs = [\"mcp\"]", toml_string(command));
    let snippet = |label: &str, text: String| Snippet { label: label.into(), text };
    vec![
        ClientSetup {
            id: "claude".into(),
            name: "Claude Code".into(),
            intro: "Run this once in a terminal. With --scope user, every project can use it.".into(),
            snippets: vec![snippet("Add the server", format!("claude mcp add --scope user openboard -- {start}"))],
            check: "Run claude mcp list: openboard should be listed and connected.".into(),
        },
        ClientSetup {
            id: "codex".into(),
            name: "Codex".into(),
            intro: "Run this once in a terminal, or add the entry to Codex's config file yourself. \
                    The CLI and the IDE extension share it."
                .into(),
            snippets: vec![
                snippet("Add the server", format!("codex mcp add openboard -- {start}")),
                snippet("Or add this to ~/.codex/config.toml (~ is your user folder)", toml),
            ],
            check: "Run codex mcp list: openboard should be listed and enabled.".into(),
        },
        ClientSetup {
            id: "antigravity".into(),
            name: "Antigravity".into(),
            intro: "Open the agent panel's … menu, choose MCP Servers, then Manage MCP Servers, then View raw config, \
                    and add the openboard entry inside mcpServers. That file is ~/.gemini/config/mcp_config.json, \
                    shared by the editor, the app, and the command line."
                .into(),
            snippets: vec![
                snippet("Add this to mcp_config.json", json),
                snippet("Or run this in a terminal", format!("agy mcp add openboard -- {start}")),
            ],
            check: "Manage MCP Servers should list openboard with its tools.".into(),
        },
    ]
}

/// A word for a shell command line: as is when it is plain, in double quotes when it has spaces.
fn shell_word(word: &str) -> String {
    let plain = !word.is_empty() && word.chars().all(|c| c.is_ascii_alphanumeric() || "_-+=:,./\\@%".contains(c));
    if plain { word.to_string() } else { format!("\"{word}\"") }
}

/// A TOML string: a literal one (no escapes, so backslashes in a Windows path stay as they are) unless
/// the text holds a single quote or a control character, then a basic one with escapes.
fn toml_string(text: &str) -> String {
    if !text.contains('\'') && !text.chars().any(char::is_control) {
        return format!("'{text}'");
    }
    let mut out = String::from("\"");
    for c in text.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\t' => out.push_str("\\t"),
            c if c.is_control() => out.push_str(&format!("\\u{:04X}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    const SPACED: &str = r"C:\Users\Jo Doe\AppData\Local\OpenBoard\openboard.exe";

    fn text(setups: &[ClientSetup], client: &str, snippet: usize) -> String {
        setups.iter().find(|setup| setup.id == client).unwrap().snippets[snippet].text.clone()
    }

    #[test]
    fn lists_the_three_clients_in_order() {
        let ids: Vec<String> = setups("openboard").into_iter().map(|setup| setup.id).collect();
        assert_eq!(ids, ["claude", "codex", "antigravity"]);
        for setup in setups("openboard") {
            assert!(!setup.name.is_empty() && !setup.intro.is_empty() && !setup.check.is_empty());
            assert!(!setup.snippets.is_empty());
        }
    }

    #[test]
    fn commands_use_the_command_as_given() {
        let all = setups("openboard");
        assert_eq!(text(&all, "claude", 0), "claude mcp add --scope user openboard -- openboard mcp");
        assert_eq!(text(&all, "codex", 0), "codex mcp add openboard -- openboard mcp");
        assert_eq!(text(&all, "antigravity", 1), "agy mcp add openboard -- openboard mcp");
    }

    #[test]
    fn a_path_with_spaces_is_quoted() {
        let all = setups(SPACED);
        let quoted = format!("\"{SPACED}\" mcp");
        assert!(text(&all, "claude", 0).ends_with(&format!("-- {quoted}")));
        assert!(text(&all, "codex", 0).ends_with(&format!("-- {quoted}")));
        assert!(text(&all, "antigravity", 1).ends_with(&format!("-- {quoted}")));
    }

    #[test]
    fn a_path_without_spaces_is_left_alone() {
        let all = setups(r"C:\Users\jo\AppData\Local\OpenBoard\openboard.exe");
        assert_eq!(
            text(&all, "claude", 0),
            r"claude mcp add --scope user openboard -- C:\Users\jo\AppData\Local\OpenBoard\openboard.exe mcp"
        );
    }

    #[test]
    fn the_antigravity_file_is_valid_json_with_the_path_intact() {
        for command in ["openboard", SPACED, r#"C:\Users\Jo "J"\openboard.exe"#] {
            let json: Value = serde_json::from_str(&text(&setups(command), "antigravity", 0)).unwrap();
            let server = &json["mcpServers"]["openboard"];
            assert_eq!(server["command"], command);
            assert_eq!(server["args"], serde_json::json!(["mcp"]));
        }
    }

    #[test]
    fn the_codex_file_entry_quotes_the_path_for_toml() {
        let entry = text(&setups(SPACED), "codex", 1);
        assert_eq!(
            entry,
            "[mcp_servers.openboard]\ncommand = 'C:\\Users\\Jo Doe\\AppData\\Local\\OpenBoard\\openboard.exe'\nargs = [\"mcp\"]"
        );
        // A path with a single quote can't sit in a literal string, so it is escaped instead.
        let entry = text(&setups(r"C:\Users\O'Brien\openboard.exe"), "codex", 1);
        assert!(entry.contains(r#"command = "C:\\Users\\O'Brien\\openboard.exe""#), "{entry}");
    }
}
