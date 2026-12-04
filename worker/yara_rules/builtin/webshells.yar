/*
 * Evidentia built-in ruleset — common web shells.
 */

rule CF_Webshell_PHP_Eval
{
    meta:
        author      = "Virtual Galaxy — Evidentia"
        description = "PHP web shell using dynamic code execution on request input"
        severity    = "critical"
    strings:
        $php   = "<?php"
        $eval  = "eval(" nocase
        $asrt  = "assert(" nocase
        $sys   = "system(" nocase
        $pass  = "passthru(" nocase
        $req   = /\$_(GET|POST|REQUEST|COOKIE)\s*\[/
    condition:
        $php and $req and (1 of ($eval, $asrt, $sys, $pass))
}

rule CF_Webshell_JSP
{
    meta:
        author      = "Virtual Galaxy — Evidentia"
        description = "JSP web shell executing runtime commands"
        severity    = "critical"
    strings:
        $a = "Runtime.getRuntime().exec" nocase
        $b = "getParameter" nocase
        $c = "<%@ page" nocase
    condition:
        all of them
}

rule CF_Webshell_ASPX
{
    meta:
        author      = "Virtual Galaxy — Evidentia"
        description = "ASP.NET web shell with process execution"
        severity    = "critical"
    strings:
        $a = "Process.Start" nocase
        $b = "Request.Form" nocase
        $c = "<%@ Page" nocase
    condition:
        2 of them
}
