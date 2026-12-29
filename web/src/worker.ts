// Runs the Rust engine (../wasm) off the main thread, so the page stays responsive.
type Engine = { memory: WebAssembly.Memory; alloc(len: number): number; dealloc(ptr: number, len: number): void; call(ptr: number, len: number): bigint }

let engine: Promise<Engine> | undefined
const load = (url: string) =>
  (engine ??= fetch(url)
    .then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error())))
    .then(bytes => WebAssembly.instantiate(bytes))
    .then(r => r.instance.exports as unknown as Engine)
    .catch(() => {
      engine = undefined
      throw new Error("The simulator didn't load. Check your connection and reload the page.")
    }))

self.onmessage = async (e: MessageEvent<{ id: number; url: string; request: unknown }>) => {
  const { id, url, request } = e.data
  try {
    const { memory, alloc, dealloc, call } = await load(url)
    const input = new TextEncoder().encode(JSON.stringify(request))
    const at = alloc(input.length)
    new Uint8Array(memory.buffer, at, input.length).set(input)
    const packed = call(at, input.length)
    const ptr = Number(packed >> 32n), len = Number(packed & 0xffffffffn)
    const reply = JSON.parse(new TextDecoder().decode(new Uint8Array(memory.buffer, ptr, len)))
    dealloc(ptr, len)
    self.postMessage({ id, ...reply })
  } catch (e) {
    self.postMessage({ id, error: e instanceof Error ? e.message : String(e) })
  }
}
