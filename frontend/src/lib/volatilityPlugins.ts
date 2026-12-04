// Curated Volatility 3 plugin catalogue for the in-app "GUI Volatility" — grouped
// into task-oriented sections, each plugin annotated with a one-line description of
// what it surfaces. ANY valid plugin path can still be typed manually; this just
// makes the common, high-value ones discoverable. `danger` flags hunting/IOC plugins.

export interface VolPlugin {
  name: string; // full Volatility plugin path
  label: string; // short human label
  desc: string; // one-line "what it does"
  danger?: boolean; // malware-hunting / anti-forensics signal
}

export interface VolCategory {
  category: string;
  os: "windows" | "linux";
  plugins: VolPlugin[];
}

// Columns surfaced first in result grids (the rest follow alphabetically).
export const MEMORY_PREFERRED_COLUMNS = [
  "PID", "PPID", "ImageFileName", "Process", "COMM", "Args", "Protocol", "LocalAddr",
  "LocalPort", "ForeignAddr", "ForeignPort", "State", "Name", "Path", "CreateTime",
];

export const VOL_CATALOG: VolCategory[] = [
  // ── Windows ───────────────────────────────────────────────────────────────
  {
    category: "Processes",
    os: "windows",
    plugins: [
      { name: "windows.pslist.PsList", label: "Process list", desc: "Active processes walked from the EPROCESS linked list" },
      { name: "windows.psscan.PsScan", label: "Process scan", desc: "Carves EPROCESS objects — finds hidden / terminated processes" },
      { name: "windows.pstree.PsTree", label: "Process tree", desc: "Parent → child process hierarchy" },
      { name: "windows.psxview.PsXView", label: "Cross-view", desc: "Cross-references multiple sources to expose hidden processes", danger: true },
      { name: "windows.sessions.Sessions", label: "Sessions", desc: "Logon sessions each process belongs to" },
    ],
  },
  {
    category: "Command & execution",
    os: "windows",
    plugins: [
      { name: "windows.cmdline.CmdLine", label: "Command lines", desc: "Full command line of each process" },
      { name: "windows.cmdscan.CmdScan", label: "Console history", desc: "Recovered cmd.exe command history (COMMAND_HISTORY)" },
      { name: "windows.consoles.Consoles", label: "Console buffers", desc: "Console input/output screen buffers" },
      { name: "windows.envars.Envars", label: "Environment vars", desc: "Per-process environment variables" },
    ],
  },
  {
    category: "Injection & malware",
    os: "windows",
    plugins: [
      { name: "windows.malfind.Malfind", label: "Malfind", desc: "RWX / no-file-backed memory — classic code-injection candidate", danger: true },
      { name: "windows.hollowprocesses.HollowProcesses", label: "Hollowing", desc: "Detects process-hollowing (image mismatch)", danger: true },
      { name: "windows.ldrmodules.LdrModules", label: "Unlinked DLLs", desc: "DLLs missing from a loader list — unlinking / injection", danger: true },
      { name: "windows.suspicious_threads.SuspiciousThreads", label: "Suspicious threads", desc: "Threads starting in unbacked/suspicious memory", danger: true },
      { name: "windows.skeleton_key_check.Skeleton_Key_Check", label: "Skeleton Key", desc: "Detects the Skeleton Key domain-controller attack", danger: true },
    ],
  },
  {
    category: "DLLs & handles",
    os: "windows",
    plugins: [
      { name: "windows.dlllist.DllList", label: "Loaded DLLs", desc: "DLLs loaded by each process" },
      { name: "windows.handles.Handles", label: "Handles", desc: "Open kernel object handles (files, keys, mutants…)" },
      { name: "windows.getsids.GetSIDs", label: "Process SIDs", desc: "Security identifiers a process runs under" },
      { name: "windows.privileges.Privs", label: "Privileges", desc: "Privileges held/enabled by each process" },
      { name: "windows.vadinfo.VadInfo", label: "VAD ranges", desc: "Virtual Address Descriptor memory regions & protections" },
    ],
  },
  {
    category: "Network",
    os: "windows",
    plugins: [
      { name: "windows.netscan.NetScan", label: "Connections (scan)", desc: "Carves TCP/UDP endpoints & connections from pool memory" },
      { name: "windows.netstat.NetStat", label: "Connections (netstat)", desc: "Active connections via tracked structures" },
    ],
  },
  {
    category: "Persistence & forensics",
    os: "windows",
    plugins: [
      { name: "windows.registry.userassist.UserAssist", label: "UserAssist", desc: "GUI program-execution history from the registry" },
      { name: "windows.registry.amcache.Amcache", label: "Amcache", desc: "Application execution evidence (Amcache.hve)" },
      { name: "windows.shimcachemem.ShimcacheMem", label: "ShimCache", desc: "Application Compatibility Cache — programs that ran" },
      { name: "windows.scheduled_tasks.ScheduledTasks", label: "Scheduled tasks", desc: "Task Scheduler entries (a common persistence spot)" },
      { name: "windows.registry.hivelist.HiveList", label: "Registry hives", desc: "Loaded registry hives & their offsets" },
    ],
  },
  {
    category: "Services, drivers & kernel",
    os: "windows",
    plugins: [
      { name: "windows.svcscan.SvcScan", label: "Services", desc: "Windows services and their state/binaries" },
      { name: "windows.svcdiff.SvcDiff", label: "Service diff", desc: "Services in memory vs. the registry — hidden services", danger: true },
      { name: "windows.modules.Modules", label: "Kernel modules", desc: "Loaded kernel drivers (linked list)" },
      { name: "windows.modscan.ModScan", label: "Modules (scan)", desc: "Carves driver objects — finds unlinked modules", danger: true },
      { name: "windows.driverscan.DriverScan", label: "Drivers", desc: "Driver objects present in memory" },
      { name: "windows.ssdt.SSDT", label: "SSDT hooks", desc: "System Service Descriptor Table hooks (rootkits)", danger: true },
      { name: "windows.callbacks.Callbacks", label: "Callbacks", desc: "Kernel notification callbacks (persistence/rootkits)", danger: true },
      { name: "windows.unhooked_system_calls.unhooked_system_calls", label: "Unhooked syscalls", desc: "EDR/AV unhooking detection", danger: true },
    ],
  },
  {
    category: "Files & artifacts",
    os: "windows",
    plugins: [
      { name: "windows.filescan.FileScan", label: "File objects", desc: "Carves FILE_OBJECTs referenced in memory" },
      { name: "windows.dumpfiles.DumpFiles", label: "Dump files", desc: "Extracts cached file contents from memory" },
      { name: "windows.mftscan.MFTScan", label: "MFT records", desc: "Recovers $MFT records found in memory" },
      { name: "windows.mutantscan.MutantScan", label: "Mutexes", desc: "Named mutants — often malware campaign markers" },
      { name: "windows.info.Info", label: "Image / OS info", desc: "Detected kernel, build, layers and metadata" },
      { name: "timeliner.Timeliner", label: "Timeline", desc: "Aggregates timestamps from many plugins into a timeline" },
    ],
  },
  // ── Linux ─────────────────────────────────────────────────────────────────
  {
    category: "Linux · processes",
    os: "linux",
    plugins: [
      { name: "linux.pslist.PsList", label: "Process list", desc: "Active task_struct processes" },
      { name: "linux.pstree.PsTree", label: "Process tree", desc: "Parent → child hierarchy" },
      { name: "linux.psaux.PsAux", label: "Process args", desc: "Full argv/command line per process" },
      { name: "linux.bash.Bash", label: "Bash history", desc: "Recovered bash command history from memory" },
    ],
  },
  {
    category: "Linux · network & files",
    os: "linux",
    plugins: [
      { name: "linux.sockstat.Sockstat", label: "Sockets", desc: "Open network sockets and their owners" },
      { name: "linux.lsof.Lsof", label: "Open files", desc: "Open file descriptors per process" },
    ],
  },
  {
    category: "Linux · rootkit checks",
    os: "linux",
    plugins: [
      { name: "linux.malfind.Malfind", label: "Malfind", desc: "Injected/executable anonymous memory", danger: true },
      { name: "linux.check_syscall.Check_syscall", label: "Syscall hooks", desc: "Hooked syscall table entries (rootkits)", danger: true },
      { name: "linux.check_modules.Check_modules", label: "Hidden modules", desc: "Kernel modules hidden from the module list", danger: true },
      { name: "linux.tty_check.tty_check", label: "TTY hooks", desc: "Hooked TTY handlers (keyloggers)", danger: true },
    ],
  },
];
