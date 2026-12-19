//! No model, credentials or project paths. The host supplies validated snapshots.
use codex_apply_patch::{
    ApplyPatchFileChange as Change, Hunk, parse_patch, verify_apply_patch_args,
};
use codex_utils_path_uri::PathUri;
use serde_json::{Value, json};
use similar::TextDiff;
use std::io::{self, Write};

type Error = Box<dyn std::error::Error>;

async fn plan() -> Result<Value, Error> {
    let mut line = String::new();
    io::stdin().read_line(&mut line)?;
    let patch: String = serde_json::from_str(&line)?;
    let mut args = parse_patch(&patch)?;
    if args.hunks.is_empty() || args.environment_id.is_some() {
        return Err("expected file changes in the current project".into());
    }
    let mut targets = Vec::new();
    for (i, hunk) in args.hunks.iter_mut().enumerate() {
        let (path, op, to) = match hunk {
            Hunk::AddFile { path, .. } => (path, "add", None),
            Hunk::DeleteFile { path } => (path, "delete", None),
            Hunk::UpdateFile {
                path, move_path, ..
            } => (path, "update", move_path.take()),
        };
        targets.push(json!({"path":path,"op":op,"to":to}));
        // Never resolve untrusted patch paths in the helper, even for move destinations.
        *path = format!("source-{i}").into();
    }
    println!("{}", json!({"targets":targets}));
    io::stdout().flush()?;
    line.clear();
    io::stdin().read_line(&mut line)?;
    let originals: Vec<Option<String>> = serde_json::from_str(&line)?;
    if originals.len() != targets.len() {
        return Err("snapshot count mismatch".into());
    }
    let temp = tempfile::tempdir()?;
    let cwd = PathUri::from_host_native_path(temp.path())?;
    let mut paths = Vec::new();
    for (hunk, text) in args.hunks.iter().zip(&originals) {
        let path = hunk.resolve_path(&cwd)?;
        if let Some(text) = text {
            std::fs::write(temp.path().join(format!("source-{}", paths.len())), text)?;
        }
        paths.push(path);
    }
    let verified = verify_apply_patch_args(args, &cwd, codex_exec_server::LOCAL_FS.as_ref(), None)
        .await
        .map_err(|e| {
            let mut msg = e.to_string();
            for (path, target) in paths.iter().zip(&targets).rev() {
                msg = msg.replace(
                    &path.inferred_native_path_string(),
                    target["path"].as_str().unwrap_or("?"),
                );
            }
            msg
        })?;
    let mut changes = Vec::new();
    for (path, before) in paths.iter().zip(&originals) {
        let (after, diff) = match &verified.changes()[path] {
            Change::Update {
                new_content,
                unified_diff,
                ..
            } => (Some(new_content), unified_diff.clone()),
            Change::Add { content } => (
                Some(content),
                TextDiff::from_lines("", content.as_str())
                    .unified_diff()
                    .to_string(),
            ),
            Change::Delete { content } => (
                None,
                TextDiff::from_lines(content.as_str(), "")
                    .unified_diff()
                    .to_string(),
            ),
        };
        changes.push(json!({"after":after,"diff":diff,"same":before.as_ref()==after}));
    }
    Ok(json!({"changes":changes}))
}

pub async fn run() {
    let result = plan()
        .await
        .unwrap_or_else(|e| json!({"error":e.to_string()}));
    println!("{result}");
}
