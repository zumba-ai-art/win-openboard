//! `openboard`, the command and MCP server, shipped beside the app so agents can run it with no setup.
//! The app's Settings shows how to connect Claude Code, Codex, and Antigravity to it.
//! It is the same command as `core/src/bin/openboard.rs`; this copy is a console program that the
//! installer places next to `openboard-desktop.exe`.

use std::process::ExitCode;

fn main() -> ExitCode {
    let status = openboard_core::cli::run(std::env::args().skip(1).collect());
    ExitCode::from(u8::try_from(status).unwrap_or(1))
}
