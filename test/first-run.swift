// Compiled with native/app/FirstRun.swift by test/first-run.test.ts, on a temporary folder.
import Foundation
let home = URL(fileURLWithPath: CommandLine.arguments[1])
try! FileManager.default.createDirectory(at: home, withIntermediateDirectories: true)
precondition(FirstRun.state(in: home).isEmpty, "a new install starts at the welcome")
FirstRun.save(["step": "brain"], in: home); FirstRun.save(["done": true], in: home)
precondition(FirstRun.state(in: home)["step"] as? String == "brain" && FirstRun.state(in: home)["done"] as? Bool == true)
for key in ["ANTHROPIC_API_KEY", "GROQ_API_KEY", "MY_TOKEN", "apiKey"] { precondition(FirstRun.isSecret(key), key) }
precondition(!FirstRun.isSecret("SKY_LOCALE"))
print("first run checks passed")
