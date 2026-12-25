#![cfg_attr(windows, windows_subsystem = "windows")]

use std::env;
use std::error::Error;
use std::ffi::OsStr;
use std::fs;
#[cfg(windows)]
use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;

type Result<T> = std::result::Result<T, Box<dyn Error>>;

fn require_file(path: PathBuf) -> Result<PathBuf> {
    if !path.is_file() {
        return Err(format!("Missing installation file {}", path.display()).into());
    }
    Ok(path)
}

fn helper_bin(dir: &Path) -> PathBuf {
    let direct = dir.join("v2/bin");
    if direct.is_dir() {
        return direct;
    }
    dir.parent()
        .map(|parent| parent.join("Resources/v2/bin"))
        .unwrap_or(direct)
}

fn desktop(dir: &Path) -> Result<Command> {
    let bin = helper_bin(dir);
    let mut paths = vec![bin];
    if let Some(path) = env::var_os("PATH") {
        paths.extend(env::split_paths(&path).filter(|dir| dir.is_absolute()));
    }
    let executable = dir
        .join("sunshine-ui")
        .with_extension(env::consts::EXE_EXTENSION);
    let mut command = Command::new(require_file(executable)?);
    command.env("PATH", env::join_paths(paths)?);
    Ok(command)
}

fn node_path(root: &Path, sha: &str) -> Result<PathBuf> {
    if sha.len() != 64 || !sha.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err("Invalid Node runtime marker".into());
    }
    let executable = if cfg!(windows) {
        "node.exe"
    } else {
        "bin/node"
    };
    Ok(root
        .join("out/runtimes")
        .join(format!("node-{sha}"))
        .join(executable))
}

fn daemon(bin: &Path) -> Result<Command> {
    let root = bin.ancestors().nth(2).ok_or("Invalid helper path")?;
    let marker = fs::read_to_string(root.join("out/orcad/.runtime-node"))?;
    let mut command = Command::new(require_file(node_path(root, marker.trim())?)?);
    command.arg(require_file(
        root.join("v2/scripts/sunshine-headless-daemon.mjs"),
    )?);
    command.env_remove("NODE_OPTIONS").env_remove("NODE_PATH");
    Ok(command)
}

#[cfg(windows)]
fn inhibit_sleep() -> Result<()> {
    use std::io::Write;
    #[link(name = "kernel32")]
    extern "system" {
        fn SetThreadExecutionState(flags: u32) -> u32;
    }
    const CONTINUOUS: u32 = 0x80000000;
    const SYSTEM_REQUIRED: u32 = 1;
    // SAFETY: these Win32 flags only affect this thread until it exits.
    if unsafe { SetThreadExecutionState(CONTINUOUS | SYSTEM_REQUIRED) } == 0 {
        return Err(io::Error::last_os_error().into());
    }
    writeln!(io::stdout(), "ready")?;
    io::copy(&mut io::stdin(), &mut io::sink())?;
    Ok(())
}

fn main() -> Result<()> {
    let executable = env::current_exe()?;
    let dir = executable.parent().ok_or("Cannot resolve installation")?;
    let stem = executable.file_stem().and_then(OsStr::to_str);
    let mut command = match stem {
        Some("sunshine-headless-daemon") => daemon(dir)?,
        #[cfg(windows)]
        Some("sunshine-keep-awake") => return inhibit_sleep(),
        _ => desktop(dir)?,
    };
    command.args(env::args_os().skip(1));
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        Err(command.exec().into())
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let mut child = command.creation_flags(CREATE_NO_WINDOW).spawn()?;
        if stem == Some("sunshine-headless-daemon") {
            std::process::exit(child.wait()?.code().unwrap_or(1))
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_paths_instead_of_runtime_hashes() {
        let path = format!("../{}", "a".repeat(61));
        assert!(node_path(Path::new("root"), &path).is_err());
    }

    #[test]
    fn resolves_macos_resources_helper_bin_without_dotdot() {
        let macos = Path::new("/Applications/Sunshine.app/Contents/MacOS");
        assert_eq!(
            helper_bin(macos),
            PathBuf::from("/Applications/Sunshine.app/Contents/Resources/v2/bin")
        );
    }
}
