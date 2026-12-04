/*
 * Evidentia built-in ruleset — generic suspicious indicators.
 * Starter rules; tune/extend per environment. `severity` meta drives finding
 * severity in the platform.
 */

rule CF_Suspicious_PowerShell_Encoded
{
    meta:
        author      = "Virtual Galaxy — Evidentia"
        description = "Encoded / obfuscated PowerShell invocation"
        severity    = "high"
    strings:
        $a = "powershell" nocase
        $b = "-enc" nocase
        $c = "-EncodedCommand" nocase
        $d = "FromBase64String" nocase
        $e = "-nop" nocase
        $f = "-w hidden" nocase
    condition:
        $a and (2 of ($b, $c, $d, $e, $f))
}

rule CF_Suspicious_Mimikatz_Strings
{
    meta:
        author      = "Virtual Galaxy — Evidentia"
        description = "Credential dumping (Mimikatz) artifacts"
        severity    = "critical"
    strings:
        $a = "sekurlsa::logonpasswords" nocase
        $b = "gentilkiwi" nocase
        $c = "mimikatz" nocase
        $d = "privilege::debug" nocase
    condition:
        any of them
}

rule CF_Suspicious_Reverse_Shell
{
    meta:
        author      = "Virtual Galaxy — Evidentia"
        description = "Common reverse-shell one-liners"
        severity    = "high"
    strings:
        $a = "/bin/sh -i" nocase
        $b = "bash -i >&" nocase
        $c = "socket.socket(socket.AF_INET" nocase
        $d = "nc -e" nocase
        $e = "/dev/tcp/" nocase
    condition:
        any of them
}
