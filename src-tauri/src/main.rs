#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use ignore::WalkBuilder;
use serde::{Deserialize, Serialize};
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::{
  fs,
  net::TcpStream,
  path::{Component, Path, PathBuf},
  process::{Child, Command, Stdio},
  sync::{Arc, Mutex},
  thread,
  time::Duration,
};
use tauri::Manager;

const API_HOST: &str = "127.0.0.1";
const API_PORT: u16 = 8000;
const EMBEDDED_API: &[u8] = include_bytes!(concat!(env!("CARGO_MANIFEST_DIR"), "/../target/release/snap-regex.exe"));

struct ApiProcess(Arc<Mutex<Option<Child>>>);

#[derive(Debug, Deserialize)]
struct Edit {
  file: String,
  find: String,
  replace: String,
  create: bool,
  delete: bool,
}

#[derive(Debug, Serialize)]
struct ResultPayload {
  files: usize,
  edits: usize,
  output: String,
}

fn collect_files(target: &Path) -> Result<Vec<PathBuf>, String> {
  if !target.is_dir() {
    return Err(format!(
      "Project root does not exist or is not a directory: {}",
      target.display()
    ));
  }

  WalkBuilder::new(target)
    .hidden(false)
    .git_ignore(true)
    .git_global(false)
    .git_exclude(false)
    .parents(false)
    .build()
    .filter_map(|entry| match entry {
      Ok(entry) if entry.file_type().is_some_and(|file_type| file_type.is_file()) => Some(Ok(entry.into_path())),
      Ok(_) => None,
      Err(error) => Some(Err(format!("Could not inspect project root: {error}"))),
    })
    .collect()
}

fn relative_name(target: &Path, file: &Path) -> String {
  file
    .strip_prefix(target)
    .unwrap_or(file)
    .to_string_lossy()
    .replace('\\', "/")
}

fn find_file(target: &Path, files: &[PathBuf], name: &str) -> Option<PathBuf> {
  let normalized = name.replace('\\', "/").trim_start_matches("./").to_string();
  files
    .iter()
    .find(|path| {
      let relative = relative_name(target, path);
      relative == normalized
        || Path::new(&relative).file_name().and_then(|part| part.to_str()) == Some(normalized.as_str())
    })
    .cloned()
}

fn diff_for(path: &str, old: &str, new: &str, create: bool, delete: bool) -> String {
  let old_lines = old.lines().count();
  let new_lines = new.lines().count();
  let old_header = if create {
    "/dev/null".to_string()
  } else {
    format!("a/{path}")
  };
  let new_header = if delete {
    "/dev/null".to_string()
  } else {
    format!("b/{path}")
  };
  let mut output =
    format!("diff --git a/{path} b/{path}\n--- {old_header}\n+++ {new_header}\n@@ -1,{old_lines} +1,{new_lines} @@\n");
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
  let mut planned: Vec<(PathBuf, String, String, bool, bool)> = Vec::new();
  for edit in &edits {
    let path = if edit.create {
      if Path::new(&edit.file).components().any(|component| {
        matches!(
          component,
          Component::ParentDir | Component::RootDir | Component::Prefix(_)
        )
      }) {
        return Err(format!("Edit path must be relative to the project root: {}", edit.file));
      }
      let candidate = target_path.join(&edit.file);
      candidate
    } else {
      find_file(&target_path, &files, &edit.file)
        .ok_or_else(|| format!("Could not find '{}' under {}", edit.file, target))?
    };
    let old =
      if let Some((_, _, current, _, _)) = planned.iter().find(|(planned_path, _, _, _, _)| planned_path == &path) {
        current.clone()
      } else if path.exists() {
        fs::read_to_string(&path).map_err(|error| format!("Could not read {}: {error}", path.display()))?
      } else {
        String::new()
      };
    let new = if edit.delete {
      if !path.exists() {
        return Err(format!("Cannot delete missing file: {}", path.display()));
      }
      String::new()
    } else if edit.create {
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
    if let Some((_, _, current, _, _)) = planned
      .iter_mut()
      .find(|(planned_path, _, _, _, _)| planned_path == &path)
    {
      *current = new;
    } else {
      planned.push((path, old, new, edit.create, edit.delete));
    };
  }
  let mut output = String::new();
  for (path, old, new, create, delete) in &planned {
    if old != new || *create || *delete {
      output.push_str(&diff_for(
        &relative_name(&target_path, path),
        old,
        new,
        *create,
        *delete,
      ));
    }
  }
  if write {
    for (path, old, new, _, delete) in &planned {
      if old == new && !delete {
        continue;
      }
      if *delete {
        fs::remove_file(path).map_err(|error| format!("Could not delete {}: {error}", path.display()))?;
      } else {
        if let Some(parent) = path.parent() {
          fs::create_dir_all(parent).map_err(|error| format!("Could not create {}: {error}", parent.display()))?;
        }
        fs::write(path, new).map_err(|error| format!("Could not write {}: {error}", path.display()))?;
      }
    }
  }
  Ok(ResultPayload {
    files: planned
      .iter()
      .filter(|(_, old, new, create, delete)| old != new || *create || *delete)
      .count(),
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

fn start_api(app: &tauri::App) -> Result<ApiProcess, Box<dyn std::error::Error>> {
  let api_port = API_PORT.to_string();
  let resource_api_dir = app.path().resource_dir()?.join("api");
  let resource_api_path = resource_api_dir.join("snap-regex-api.exe");
  let (api_dir, api_path) = if resource_api_path.is_file() {
    (resource_api_dir, resource_api_path)
  } else {
    let api_dir = app.path().app_data_dir()?.join("api");
    let api_path = api_dir.join("snap-regex-api.exe");
    fs::create_dir_all(&api_dir)?;

    if !api_path.is_file() || fs::metadata(&api_path)?.len() != EMBEDDED_API.len() as u64 {
      fs::write(&api_path, EMBEDDED_API)?;
    }

    (api_dir, api_path)
  };

  if !api_path.is_file() {
    return Err(format!("Bundled Laravel API was not found at {}", api_path.display()).into());
  }

  let mut command = Command::new(&api_path);
  #[cfg(windows)]
  command.creation_flags(0x08000000);

  let mut child = command
    .args(["serve", "--host", API_HOST, "--port", &api_port])
    .current_dir(&api_dir)
    .env("APP_BASE_PATH", &api_dir)
    .env("APP_ENV", "production")
    .env("APP_DEBUG", "false")
    .env("APP_URL", format!("http://{API_HOST}:{API_PORT}"))
    .env("DB_CONNECTION", "postgres")
    .env("DATABASE_URL", "postgres://postgres@127.0.0.1/laravel")
    .stdout(Stdio::null())
    .stderr(Stdio::null())
    .spawn()?;

  for _ in 0..100 {
    if TcpStream::connect((API_HOST, API_PORT)).is_ok() {
      return Ok(ApiProcess(Arc::new(Mutex::new(Some(child)))));
    }

    thread::sleep(Duration::from_millis(50));
  }

  let _ = child.kill();
  let _ = child.wait();
  Err(format!("Laravel API did not start on {API_HOST}:{API_PORT}").into())
}

fn main() {
  tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_store::Builder::new().build())
    .invoke_handler(tauri::generate_handler![preview_edits, apply_edits])
    .setup(|app| {
      let api = start_api(app)?;
      app.manage(api);
      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("failed to build Snap Regex")
    .run(|app_handle, event| {
      if matches!(event, tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit) {
        let api = app_handle.state::<ApiProcess>();
        if let Ok(mut process) = api.0.lock() {
          if let Some(mut child) = process.take() {
            let _ = child.kill();
            let _ = child.wait();
          }
        };
      }
    });
}
