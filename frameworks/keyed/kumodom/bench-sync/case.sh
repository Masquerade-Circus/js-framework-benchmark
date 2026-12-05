#!/usr/bin/env bash
set -euo pipefail
[[ $# == 6 ]]
work=$1
shift
exec 9<"$work"
export TMPDIR="/proc/$BASHPID/fd/9"
export DBUS_SESSION_BUS_ADDRESS=unix:path=/dev/null
export NODE_DISABLE_COMPILE_CACHE=1
cg="/sys/fs/cgroup$(cut -d: -f3 /proc/self/cgroup)"
page=$(getconf PAGESIZE)
effective=$((1000000000 / page * page))
record() {
  local code=$?
  printf 'CASE_PEAK %s\nCASE_SWAP_PEAK %s\n' "$(<"$cg/memory.peak")" "$(<"$cg/memory.swap.peak")"
  while read -r event count; do printf 'CASE_EVENT %s %s\n' "$event" "$count"; done < "$cg/memory.events"
  printf 'CASE_EXIT %s\n' "$code"
}
trap record EXIT
max=$(<"$cg/memory.max") swap=$(<"$cg/memory.swap.max")
printf 'CASE_CGROUP %s\nCASE_MAX %s\nCASE_SWAP_MAX %s\n' "$cg" "$max" "$swap"
[[ $max == "$effective" && $swap == 0 ]]
ancestor=${cg%/*}
while [[ $ancestor != /sys/fs/cgroup ]]; do
  for counter in max high; do
    cap=$(<"$ancestor/memory.$counter")
    [[ $cap == max || $cap -ge $effective ]]
  done
  ancestor=${ancestor%/*}
done
node "$@"
