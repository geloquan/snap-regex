#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::{
  fs,
  path::{Path, PathBuf},
};

#[derive(Debug, Deserialize)]
struct Edit {
  file: String,
  find: String,
  replace: String,
  create: bool,
}

#[derive(Debug, Serialize)]
struct ResultPayload {
  files: usize,
  edits: usize,
  output: String,
}

fn collect_files(target: &Path) -> Result<Vec<PathBuf>, String> {
  if target.is_file() {
    return Ok(vec![target.to_path_buf()]);
  }
  if !target.is_dir() {
    return Err(format!("Target does not exist: {}", target.display()));
  }
  let mut files = Vec::new();
  let mut pending = vec![target.to_path_buf()];
  while let Some(directory) = pending.pop() {
    for entry in fs::read_dir(&directory).map_err(|error| format!("Could not read {}: {error}", directory.display()))? {
      let path = entry
        .map_err(|error| format!("Could not inspect {}: {error}", directory.display()))?
        .path();
      if path.is_dir() {
        pending.push(path);
      } else if path.is_file() {
        files.push(path);
      }
    }
  }
  Ok(files)
}

fn relative_name(target: &Path, file: &Path) -> String {
  if target.is_file() {
    return target
      .file_name()
      .and_then(|name| name.to_str())
      .unwrap_or_default()
      .replace('\\', "/");
  }
  file
    .strip_prefix(target)
    .unwrap_or(file)
    .to_string_lossy()
    .replace('\\', "/")
}

fn find_file(target: &Path, files: &[PathBuf], name: &str) -> Option<PathBuf> {
  let normalized = name.replace('\\', "/").trim_start_matches("./").to_string();
  if target.is_file() {
    let target_name = target.file_name().and_then(|part| part.to_str()).unwrap_or_default();
    return (normalized == target_name || normalized == target.to_string_lossy()).then(|| target.to_path_buf());
  }
  files
    .iter()
    .find(|path| {
      let relative = relative_name(target, path);
      relative == normalized
        || Path::new(&relative).file_name().and_then(|part| part.to_str()) == Some(normalized.as_str())
    })
    .cloned()
}

fn diff_for(path: &str, old: &str, new: &str) -> String {
  let old_lines = old.lines().count();
  let new_lines = new.lines().count();
  let mut output = format!(
    "diff --git a/{0} b/{0}\n--- a/{0}\n+++ b/{0}\n@@ -1,{1} +1,{2} @@\n",
    path, old_lines, new_lines
  );
  for line in old.lines() {
    output.push_str(&format!("-{line}\n"));
  }
  for line in new.lines() {
    output.push_str(&format!("+{line}\n"));
  }
  output
}

fn process(target: String, edits: Vec<Edit>, write: bool) -> Result<ResultPayload, String> {
  let target_path = PathBuf::from(&target);
  let files = collect_files(&target_path)?;
  let mut planned: Vec<(PathBuf, String, String)> = Vec::new();
  for edit in &edits {
    let path = if edit.create {
      if !target_path.is_dir() {
        return Err("CREATE edits require a directory target.".into());
      }
      let candidate = target_path.join(&edit.file);
      if candidate.strip_prefix(&target_path).is_err() {
        return Err(format!("Edit path escapes target: {}", edit.file));
      }
      candidate
    } else {
      find_file(&target_path, &files, &edit.file)
        .ok_or_else(|| format!("Could not find '{}' under {}", edit.file, target))?
    };
    let old = if let Some((_, _, current)) = planned.iter().find(|(planned_path, _, _)| planned_path == &path) {
      current.clone()
    } else if path.exists() {
      fs::read_to_string(&path).map_err(|error| format!("Could not read {}: {error}", path.display()))?
    } else {
      String::new()
    };
    let new = if edit.create {
      if path.exists() {
        return Err(format!("Cannot create existing file: {}", path.display()));
      }
      edit.replace.clone()
    } else {
      let occurrences = old.matches(&edit.find).count();
      if occurrences != 1 {
        return Err(format!(
          "FIND for '{}' matched {occurrences} times in {}",
          edit.file,
          path.display()
        ));
      }
      old.replacen(&edit.find, &edit.replace, 1)
    };
    if let Some((_, original, current)) = planned.iter_mut().find(|(planned_path, _, _)| planned_path == &path) {
      if original != &old {
        return Err(format!("Internal edit planning conflict for {}", path.display()));
      }
      *current = new;
    } else {
      planned.push((path, old, new));
    }
  }
  let mut output = String::new();
  for (path, old, new) in &planned {
    if old != new {
      output.push_str(&diff_for(&relative_name(&target_path, path), old, new));
    }
  }
  if write {
    for (path, old, new) in &planned {
      if old == new {
        continue;
      }
      if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| format!("Could not create {}: {error}", parent.display()))?;
      }
      fs::write(path, new).map_err(|error| format!("Could not write {}: {error}", path.display()))?;
    }
  }
  Ok(ResultPayload {
    files: planned.iter().filter(|(_, old, new)| old != new).count(),
    edits: edits.len(),
    output,
  })
}

#[tauri::command]
fn preview_edits(target: String, edits: Vec<Edit>) -> Result<ResultPayload, String> {
  process(target, edits, false)
}

#[tauri::command]
fn apply_edits(target: String, edits: Vec<Edit>) -> Result<ResultPayload, String> {
  process(target, edits, true)
}

fn main() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_store::Builder::new().build())
    .invoke_handler(tauri::generate_handler![preview_edits, apply_edits])
    .run(tauri::generate_context!())
    .expect("failed to run Snap Regex");
}
