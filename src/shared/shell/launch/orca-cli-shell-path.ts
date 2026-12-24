// Login profiles can rebuild PATH; re-add Sunshine's CLI first and Sunshine's own agent copies last.
export const ORCA_CLI_POSIX_PATH_RESTORE = `_sunshine_cli_bin_dir="\${SUNSHINE_CLI_BIN_DIR:-\${ORCA_CLI_BIN_DIR:-}}"
if [ -n "$_sunshine_cli_bin_dir" ]; then
  case "\${PATH:-}" in
    "$_sunshine_cli_bin_dir"|"$_sunshine_cli_bin_dir":*) ;;
    *) export PATH="$_sunshine_cli_bin_dir\${PATH:+:$PATH}" ;;
  esac
fi
unset _sunshine_cli_bin_dir
if [ -n "\${ORCA_MANAGED_AGENT_PATH:-}" ]; then
  case ":\${PATH:-}:" in
    *":$ORCA_MANAGED_AGENT_PATH:"*) ;;
    *) export PATH="\${PATH:+$PATH:}$ORCA_MANAGED_AGENT_PATH" ;;
  esac
fi`

// Fish equivalent of ORCA_CLI_POSIX_PATH_RESTORE; never uses bare fish_add_path (which mutates universal $fish_user_paths).
export const ORCA_CLI_FISH_PATH_RESTORE = `set -l _sunshine_cli_bin_dir ""
if set -q SUNSHINE_CLI_BIN_DIR; and test -n "$SUNSHINE_CLI_BIN_DIR"
  set _sunshine_cli_bin_dir "$SUNSHINE_CLI_BIN_DIR"
else if set -q ORCA_CLI_BIN_DIR; and test -n "$ORCA_CLI_BIN_DIR"
  set _sunshine_cli_bin_dir "$ORCA_CLI_BIN_DIR"
end
if test -n "$_sunshine_cli_bin_dir"
  if not set -q PATH[1]; or test "x$PATH[1]" != "x$_sunshine_cli_bin_dir"
    set -l _orca_path_rest
    for _orca_path_entry in $PATH
      if test "x$_orca_path_entry" != "x$_sunshine_cli_bin_dir"
        set -a _orca_path_rest "$_orca_path_entry"
      end
    end
    set -gx PATH "$_sunshine_cli_bin_dir" $_orca_path_rest
  end
end
if set -q ORCA_MANAGED_AGENT_PATH
  for _orca_agent_dir in $ORCA_MANAGED_AGENT_PATH
    if test -n "$_orca_agent_dir"; and not contains -- "$_orca_agent_dir" $PATH
      set -gx PATH $PATH "$_orca_agent_dir"
    end
  end
end`
