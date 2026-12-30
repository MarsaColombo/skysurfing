// Compiled with native/app/Keychain.swift by test/keychain.test.ts, on a temporary home and keychain.
import Foundation
precondition(KeychainStore.apiKey() == nil, "nothing kept yet")
try! KeychainStore.saveAPIKey("sk-ant-test-00000001"); precondition(KeychainStore.apiKey() == "sk-ant-test-00000001")
try! KeychainStore.saveAPIKey("sk-ant-test-00000002"); precondition(KeychainStore.apiKey() == "sk-ant-test-00000002", "replaced")
for bad in ["short", "sk-ant \"quoted\" key", "sk-ant-key\nadd-generic-password"] { precondition((try? KeychainStore.saveAPIKey(bad)) == nil, bad) }
precondition(KeychainStore.apiKey() == "sk-ant-test-00000002", "a refused key leaves the good one")
try! KeychainStore.saveAPIKey(""); precondition(KeychainStore.apiKey() == nil, "forgotten")
print("keychain checks passed")
