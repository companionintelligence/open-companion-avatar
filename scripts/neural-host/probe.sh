# Read-only. Prints labelled sections for parse() in hardware.mjs. Names no user, host or serial number.
say() { printf '\n@@%s\n' "$1"; }
say system; uname -sm
say disk; df -Pk "$HOME" 2>/dev/null | tail -1 | awk '{print $4}'
case "$(uname -s)" in
Darwin)
  say cpu; sysctl -n machdep.cpu.brand_string
  say cores; sysctl -n hw.physicalcpu
  say memory; sysctl -n hw.memsize
  say vmstat; vm_stat
  say macos; sw_vers -productVersion
  ;;
Linux)
  say cpu; sed -n 's/^model name[^:]*: //p' /proc/cpuinfo | head -1
  say cores; getconf _NPROCESSORS_ONLN
  say meminfo; grep -E '^(MemTotal|MemAvailable):' /proc/meminfo
  say amd
  # Render nodes have a one-to-one relationship with KFD devices. Two identical cards
  # can have identical memory usage, and KFD and DRM can enumerate in different orders.
  for render in /sys/class/drm/renderD*; do
    d="$render/device"
    [ "$(cat "$d/vendor" 2>/dev/null)" = 0x1002 ] || continue
    [ -r "$d/mem_info_vram_total" ] || continue
    minor=${render##*renderD}
    gfx=$(awk -v minor="$minor" '
      FNR == 1 {version = render = 0}
      $1 == "gfx_target_version" {version = $2}
      $1 == "drm_render_minor" {render = $2}
      render == minor && version {print version; exit}
    ' /sys/class/kfd/kfd/topology/nodes/*/properties 2>/dev/null)
    id=$(cat "$d/device" 2>/dev/null)
    rev=$(cat "$d/revision" 2>/dev/null)
    name=$(awk -F ',[[:space:]]*' -v id="${id#0x}" -v rev="${rev#0x}" '
      tolower($1) == id && tolower($2) == rev {print $3; exit}
    ' /usr/share/libdrm/amdgpu.ids 2>/dev/null)
    echo "$(cat "$d/mem_info_vram_total") $(cat "$d/mem_info_vram_used") $(cat "$d/mem_info_gtt_total") $(cat "$d/mem_info_gtt_used") ${gfx:-0} $name"
  done
  say rocm; if [ -r /dev/kfd ] && [ -w /dev/kfd ]; then echo kfd; fi; for p in /opt/rocm /opt/rocm-*; do [ -d "$p/lib" ] && echo lib && break; done
  say nvidia; PATH="$PATH:/usr/lib/wsl/lib" nvidia-smi --query-gpu=name,driver_version,memory.total,memory.free --format=csv,noheader,nounits 2>/dev/null
  ;;
esac
say end
