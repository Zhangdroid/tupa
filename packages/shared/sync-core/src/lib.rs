//! Offline client policy. No I/O, heap, global state, provider or host pointers.
#![cfg_attr(not(test), no_std)]

#[cfg(all(not(test), target_arch = "wasm32"))]
#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

// Each export has identical integer arguments on the C, WASM and JVM boundaries.
// JNI passes two opaque pointers before the arguments. Neither escapes this call.
macro_rules! export {
    ($name:ident, $jni:ident, ($($arg:ident: $ty:ty),*) -> $ret:ty $body:block) => {
        #[no_mangle]
        pub extern "C" fn $name($($arg: $ty),*) -> $ret $body

        #[cfg(not(target_arch = "wasm32"))]
        #[no_mangle]
        pub extern "system" fn $jni(_: *mut u8, _: *mut u8, $($arg: $ty),*) -> $ret {
            $name($($arg),*)
        }
    };
}

mod calendar;
mod home;
mod itinerary;
mod money;
mod storage;
mod sync;

pub use calendar::*;
pub use home::*;
pub use itinerary::*;
pub use money::*;
pub use storage::*;
pub use sync::*;
