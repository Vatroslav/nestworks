#!/bin/bash
input=$(cat)
file_path=$(echo "$input" | python -c "import sys,json; print(json.load(sys.stdin)['tool_input'].get('file_path',''))" 2>/dev/null)
[ -z "$file_path" ] && exit 0
[ ! -f "$file_path" ] && exit 0

# Only this repo's files: a session here also edits the game's page in the game-development repo.
repo=$(git -C "$(dirname "$0")" rev-parse --show-toplevel 2>/dev/null) || exit 0
inside=$(python -c "import os,sys; n=lambda p: os.path.normcase(os.path.abspath(p)); print(n(sys.argv[1]).startswith(n(sys.argv[2]) + os.sep))" "$file_path" "$repo" 2>/dev/null)
[ "$inside" = "True" ] || exit 0

case "$file_path" in
  *.js|*.mjs)
    npx prettier --write "$file_path" 2>/dev/null
    npx eslint --fix "$file_path" 2>/dev/null
    ;;
  *.json|*.css|*.html|*.md)
    npx prettier --write "$file_path" 2>/dev/null
    ;;
esac
exit 0
