# Build Rust → WASM TEE contract

Requirements:
- Rust with `wasm32-unknown-unknown` target:
  `rustup target add wasm32-unknown-unknown`

Build:
```bash
cd contracts
cargo build --release --target wasm32-unknown-unknown
```

Output: `target/wasm32-unknown-unknown/release/veil_guard_tee.wasm`

Register inside T3N enclave:
```ts
await tenant.contracts.register('guardrail', wasmBytes);
```

The compiled WASM contract enforces delegated-DID policy, allowlisted domains,
and secret placeholder injection entirely inside the hardware-isolated TEE.
