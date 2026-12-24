fn main() {
    println!("cargo:rerun-if-env-changed=KOLLA_URL");
    let url = std::env::var("KOLLA_URL").expect("set KOLLA_URL to the address of the site");
    assert!(url.starts_with("https://"), "KOLLA_URL must start with https://");
    tauri_build::build();
}
