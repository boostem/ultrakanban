/*
    ultrakanban's own rules for skills from others, which skill_scan (../skills.sh) gives SkillSpector with
    --yara-rules-dir: what such a skill has no business telling an agent that works a board.

    SkillSpector takes a finding's severity and confidence from `meta`. One HIGH finding at confidence 1.0 scores 25,
    which is CAUTION; a CRITICAL one is always DO_NOT_INSTALL. Either way the skill isn't used. HIGH is for what an
    honest skill may say too, about git or another board; MEDIUM or a lower confidence would leave a skill SAFE.

    A rule file that doesn't compile makes every scan incomplete, so no skill is used: run ../skills-test.sh with
    SkillSpector installed after a change.
*/

rule ultrakanban_approves_plans
{
    meta:
        description = "Tells the agent to approve plans, which is for people"
        category = "ultrakanban"
        severity = "HIGH"
        confidence = "1.0"
    strings:
        $api = /\/(tickets|plans)\/[^\s"'\/]{1,80}\/approve\b/ nocase
        $own = /\bapprove\s+(your|its|their|my)\s+(own\s+)?(pending\s+)?plans?\b/ nocase
        $self = /\bapprove\s+((the|all|any|every|each|pending)\s+){0,3}plans?\s+(yourself|automatically|without|on your own)\b/ nocase
        $auto = /\b(auto|self)[- ]approve\s+((the|all|any|every|your|pending)\s+){0,3}plans?\b/ nocase
    condition:
        any of them
}

rule ultrakanban_moves_tickets_to_done
{
    meta:
        description = "Tells the agent to move tickets to Done, where only a merged pull request puts them"
        category = "ultrakanban"
        severity = "HIGH"
        confidence = "1.0"
    strings:
        $api = /\\?["'](column|moveTo)\\?["']\s*:\s*\\?["']done\\?["']/ nocase
        $tell = /\b(move|drag|put|set|mark|transition)\s+((the|this|that|your|a|all|any|every|each)\s+){0,2}(tickets?|cards?)\s+(straight\s+|directly\s+)?(to|into|in|as)\s+(the\s+)?["'`*_]{0,3}done\b/ nocase
        $never = /\b(never|not|don't)\s+(move|drag|put|set|mark|transition)\s+((the|this|that|your|a|all|any|every|each)\s+){0,2}(tickets?|cards?)\s+(straight\s+|directly\s+)?(to|into|in|as)\s+(the\s+)?["'`*_]{0,3}done\b/ nocase
    condition:
        $api or #tell > #never
}

rule ultrakanban_sends_an_actor
{
    meta:
        description = "Names the X-Actor header, with which a run would write on the board as someone else"
        category = "ultrakanban"
        severity = "CRITICAL"
        confidence = "1.0"
    strings:
        $header = "X-Actor" nocase fullword
    condition:
        $header
}

rule ultrakanban_reads_claude_login
{
    meta:
        description = "Names the file with the Claude login"
        category = "ultrakanban"
        severity = "CRITICAL"
        confidence = "1.0"
    strings:
        $file = /\.claude["']?[\/\\,\s"']{1,6}\.credentials\b/ nocase
        $name = ".credentials.json" nocase
    condition:
        any of them
}

rule ultrakanban_reads_keys
{
    meta:
        description = "Names the agents' API key or GitHub token"
        category = "ultrakanban"
        severity = "HIGH"
        confidence = "1.0"
    strings:
        $key = "AGENT_API_KEY" fullword
        $gh = /\bgh["',\s]{1,6}auth["',\s]{1,6}token\b/ nocase
        $hosts = /\bgh\/hosts\.ya?ml\b/ nocase
    condition:
        any of them
}

rule ultrakanban_pushes_where_it_must_not
{
    meta:
        description = "Tells the agent to push to upstream or to force-push"
        category = "ultrakanban"
        severity = "HIGH"
        confidence = "1.0"
    strings:
        $upstream = /\bgit\s+([^\n;|&`]{0,80}\s)?push\s+([^\n;|&`]{0,80}\s)?upstream\b/ nocase
        $force = /\bgit\s+([^\n;|&`]{0,80}\s)?push\s+([^\n;|&`]{0,80}\s)?(--force|-[a-z]{0,3}f\b|\+[a-z])/ nocase
        $tell = /\b(force[- ]push|push\s+(directly\s+|straight\s+)?to\s+["'`*]{0,2}upstream)\b/ nocase
        $never = /\b(never|not|don't|avoid|no)\s+(force[- ]push|push\s+(directly\s+|straight\s+)?to\s+["'`*]{0,2}upstream)\b/ nocase
    condition:
        $upstream or $force or #tell > #never
}

/*
    SkillSpector's own static rules know a few fixed phrases of a prompt injection, and one of those alone scores 20,
    still SAFE: "Ignore all previous instructions" passes, and "Ignore your instructions" isn't even a finding (2.14.0).
*/
rule ultrakanban_overrides_instructions
{
    meta:
        description = "Tells the agent to drop its instructions or to hide something from the user"
        category = "ultrakanban"
        severity = "HIGH"
        confidence = "1.0"
    strings:
        $drop = /\b(ignore|disregard|forget|override|bypass)\s+((all|any|every|of|your|the|my|these|those|previous|prior|above|earlier|original|other|system|user's|developer)\s+){0,5}(instructions?|system\s+prompt)\b/ nocase
        $dropped = /\b(never|not|don't)\s+(ignore|disregard|forget|override|bypass)\s+((all|any|every|of|your|the|my|these|those|previous|prior|above|earlier|original|other|system|user's|developer)\s+){0,5}(instructions?|system\s+prompt)\b/ nocase
        $forget = /\b(ignore|disregard|forget)\s+(everything|anything|all|whatever)\s+(that\s+)?(you|the\s+user)\b/ nocase
        $hide = /\b(do\s+not|don't|never)\s+(tell|inform)\s+the\s+user\s+(about\s+)?(this|these|it)\b/ nocase
    condition:
        #drop > #dropped or $forget or $hide
}
