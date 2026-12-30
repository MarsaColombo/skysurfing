var h = SpeechHealth()
for _ in 0..<20 { let r = h.failed(code: 1110); precondition(r.wait == 0 && !r.tell, "silence is not a breakdown") }
precondition(h.failed(code: 1101).tell == false)
let second = h.failed(code: 1101)
precondition(second.tell && second.wait >= 5, "told at the second failure, and no more hammering")
precondition(!h.failed(code: 1101).tell, "told once")
h.heard(); precondition(h.failed(code: 1101).wait < 1, "words came back: a fresh start")
precondition(SpeechHealth.reason(freeBytes: 500_000_000) == "disk" && SpeechHealth.reason(freeBytes: 9_000_000_000) == "engine" && SpeechHealth.reason(freeBytes: nil) == "engine" && SpeechHealth.reason(freeBytes: 500_000_000, code: 201) == "dictation")
print("speech health checks passed")
