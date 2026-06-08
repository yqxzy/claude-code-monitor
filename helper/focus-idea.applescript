-- Claude Monitor 跳转 helper（独立 .app，可在「辅助功能」中单独稳定授权）
-- 协议：
--   入参：~/.claude/claude-monitor-focus-target  （一行，目标项目名）
--   结果：~/.claude/claude-monitor-focus-result  （focused::titles / no-window::titles / no-app / no-target）
-- Claude Monitor 先写 target 文件，再 `open` 本 app；本 app 读 target、执行聚焦、写 result。

on run
	doFocus()
end run

on reopen
	doFocus()
end reopen

on doFocus()
	set homePath to (POSIX path of (path to home folder))
	set targetFile to homePath & ".claude/claude-monitor-focus-target"
	set resultFile to homePath & ".claude/claude-monitor-focus-result"
	set projName to ""
	try
		set projName to (do shell script "cat " & quoted form of targetFile & " | tr -d '\\n'")
	end try
	if projName is "" then
		writeResult(resultFile, "no-target")
		return
	end if
	-- 关键：无论 focusIdea 内部 System Events 是否抛错，都要把结果/错误写进 result，
	-- 否则主程序会一直读不到 result 而走超时兜底（表现为只激活当前窗口）。
	set res to "err"
	try
		set res to focusIdea(projName)
	on error errMsg number errNum
		set res to "error::" & errNum & "::" & errMsg
	end try
	writeResult(resultFile, res)
end doFocus

on writeResult(p, txt)
	try
		do shell script "printf '%s' " & quoted form of txt & " > " & quoted form of p
	end try
end writeResult

on focusIdea(projName)
	tell application "System Events"
		set ideaProcs to (every application process whose bundle identifier is "com.jetbrains.intellij")
		if (count of ideaProcs) is 0 then
			set ideaProcs to (every application process whose name contains "IDEA" or name contains "idea")
		end if
		if (count of ideaProcs) is 0 then return "no-app::no-idea-process"
		set matchedWin to missing value
		set matchedProc to missing value
		set titleList to {}
		set diag to {}
		ignoring case
			repeat with p in ideaProcs
				set pname to "?"
				try
					set pname to (name of p as text)
				end try
				-- 用 try 包裹窗口枚举，避免单个进程报错中断整体
				set wins to {}
				try
					set wins to (windows of p)
				end try
				set end of diag to (pname & "(" & (count of wins) & "w)")
				repeat with w in wins
					set wname to ""
					try
						set wname to (name of w as text)
					end try
					set end of titleList to wname
					if (matchedWin is missing value) and (wname contains projName) then
						set matchedWin to w
						set matchedProc to p
					end if
				end repeat
			end repeat
		end ignoring
		set AppleScript's text item delimiters to "|"
		set titlesStr to (titleList as text)
		set diagStr to (diag as text)
		set AppleScript's text item delimiters to ""
		if matchedWin is missing value then return "no-window::" & titlesStr & "::procs=" & diagStr
		set frontmost of matchedProc to true
		perform action "AXRaise" of matchedWin
		return "focused::" & titlesStr
	end tell
end focusIdea
