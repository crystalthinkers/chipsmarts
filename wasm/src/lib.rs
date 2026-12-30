//! Runs the engine inside a web page. JSON goes in and comes out through shared memory:
//! the page calls `alloc`, writes a request, calls `call`, reads the reply, then frees it.

use chipsmarts_engine::{self as engine, Settings, Strategy};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
#[serde(tag = "job", rename_all = "lowercase")]
enum Request {
    Builtins,
    Check { strategy: Strategy, settings: Settings },
    Simulate { strategy: Strategy, settings: Settings, seed: u64 },
    Stats { strategy: Strategy, seed: u64 },
    Sizes { strategy: Strategy, settings: Settings, openings: Vec<f64>, seed: u64 },
    Game { request: engine::GameRequest },
    Run { strategy: Strategy, settings: Settings, pockets: Vec<usize>, from: usize },
    Coach { strategy: Strategy, settings: Settings, pockets: Vec<usize> },
}

fn answer(input: &[u8]) -> Result<Value, String> {
    let request = serde_json::from_slice(input).map_err(|_| "Some of those values are not valid.".to_string())?;
    let value = match request {
        Request::Builtins => serde_json::to_value(engine::builtins()),
        Request::Check { strategy, settings } => {
            engine::check(&strategy, &settings)?;
            Ok(Value::Null)
        }
        Request::Simulate { strategy, settings, seed } => {
            engine::check(&strategy, &settings)?;
            serde_json::to_value(engine::simulate(&strategy, &settings, seed))
        }
        Request::Sizes { strategy, settings, openings, seed } => serde_json::to_value(engine::bet_sizes(&strategy, &settings, &openings, seed)?),
        Request::Game { request } => serde_json::to_value(engine::game(&request)?),
        Request::Run { strategy, settings, pockets, from } => serde_json::to_value(engine::play_on(&strategy, &settings, &pockets, from)?),
        Request::Coach { strategy, settings, pockets } => serde_json::to_value(engine::coach(&strategy, &settings, &pockets)?),
        Request::Stats { strategy, seed } => {
            strategy.check()?;
            serde_json::to_value(engine::standard_stats(&strategy, seed))
        }
    };
    value.map_err(|e| e.to_string())
}

#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()) as *mut u8
}

/// # Safety
/// `ptr` and `len` must describe a buffer from `alloc` or `call` that hasn't been freed.
#[no_mangle]
pub unsafe extern "C" fn dealloc(ptr: *mut u8, len: usize) {
    drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)));
}

/// Takes ownership of the request. Returns the reply's address in the high 32 bits and its length in the low 32.
///
/// # Safety
/// `ptr` and `len` must describe a buffer from `alloc` that hasn't been freed.
#[no_mangle]
pub unsafe extern "C" fn call(ptr: *mut u8, len: usize) -> u64 {
    let input = Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len));
    let reply = match answer(&input) {
        Ok(value) => json!({ "ok": value }),
        Err(error) => json!({ "error": error }),
    };
    let bytes = reply.to_string().into_bytes().into_boxed_slice();
    let size = bytes.len() as u64;
    ((Box::into_raw(bytes) as *mut u8 as usize as u64) << 32) | size
}
