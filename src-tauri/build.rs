fn main() {
    // Local unit tests are optional in source-only checkouts.
    println!("cargo:rustc-check-cfg=cfg(local_tests)");
    println!("cargo:rerun-if-changed=src/vault");
    if std::path::Path::new("src/vault/tests.rs").is_file() {
        println!("cargo:rustc-cfg=local_tests");
    }

    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        cc::Build::new()
            .file("native/CalendarBridge.m")
            .file("native/Services.m")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .compile("lifeos_calendar");
        for framework in [
            "EventKit",
            "AppKit",
            "Foundation",
            "ImageIO",
            "CoreGraphics",
            "LocalAuthentication",
            "UserNotifications",
        ] {
            println!("cargo:rustc-link-lib=framework={framework}");
        }
        println!("cargo:rerun-if-changed=native/CalendarBridge.m");
        println!("cargo:rerun-if-changed=native/Services.m");
    }
    tauri_build::build()
}
