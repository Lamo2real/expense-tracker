#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{
    net::TcpStream,
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::Duration,
};

use tauri::{
    App, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    webview::{NewWindowResponse, PageLoadEvent},
    window::Color,
};
use tauri_plugin_window_state::StateFlags;

const APP_URL: &str = env!("KOLLA_URL");
const PAPER: Color = Color(0xfa, 0xf6, 0xf1, 0xff);

fn main() {
    let window_state = tauri_plugin_window_state::Builder::new()
        .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
        .build();

    tauri::Builder::default()
        .plugin(window_state)
        .setup(|app| Ok(open_window(app)?))
        .run(tauri::generate_context!())
        .expect("Kolla could not start");
}

/// Starts on the bundled waiting page (`ui/`), then moves on to the site as soon as it can be reached.
fn open_window(app: &App) -> tauri::Result<()> {
    let site = Url::parse(APP_URL).expect("KOLLA_URL is not a valid address");
    let opened = Arc::new(AtomicBool::new(false));

    let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
        .title("Kolla")
        .inner_size(1180.0, 820.0)
        .min_inner_size(380.0, 600.0)
        .prevent_overflow()
        .center()
        .background_color(PAPER)
        .visible(false) // shown below, once its last position is restored
        .initialization_script("window.__DESKTOP__ = true;")
        .on_navigation({
            let site = site.clone();
            move |url| {
                let stay = belongs_here(url, &site);
                if !stay {
                    open_in_browser(url);
                }
                stay
            }
        })
        .on_new_window(|url, _| {
            open_in_browser(&url);
            NewWindowResponse::Deny
        })
        .on_page_load({
            let site = site.clone();
            let opened = opened.clone();
            move |_, page| {
                if page.event() == PageLoadEvent::Finished && page.url().origin() == site.origin() {
                    opened.store(true, Ordering::Relaxed);
                }
            }
        })
        .build()?;
    window.show()?;

    thread::spawn(move || open_site(&window, &site, &opened));
    Ok(())
}

fn open_site(window: &WebviewWindow, site: &Url, opened: &AtomicBool) {
    while !opened.load(Ordering::Relaxed) {
        let reachable = can_reach(site);
        if reachable {
            let _ = window.navigate(site.clone());
        }
        // A started load gets time to finish before it is tried again.
        thread::sleep(Duration::from_secs(if reachable { 20 } else { 2 }));
    }
}

fn can_reach(site: &Url) -> bool {
    site.socket_addrs(|| None).is_ok_and(|addresses| {
        addresses
            .iter()
            .any(|address| TcpStream::connect_timeout(address, Duration::from_secs(3)).is_ok())
    })
}

/// Only the site and the bundled waiting page (tauri://localhost, on Windows http://tauri.localhost) open in the window.
fn belongs_here(url: &Url, site: &Url) -> bool {
    url.origin() == site.origin()
        || (url.scheme() == "tauri" && url.host_str() == Some("localhost"))
        || (url.scheme() == "http" && url.host_str() == Some("tauri.localhost"))
}

fn open_in_browser(url: &Url) {
    if matches!(url.scheme(), "https" | "http" | "mailto") {
        let _ = tauri_plugin_opener::open_url(url.as_str(), None::<&str>);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_site_opens_in_the_window() {
        let site = Url::parse("https://kolla.example/").unwrap();
        let stays = |url: &str| belongs_here(&Url::parse(url).unwrap(), &site);

        assert!(stays("https://kolla.example/costs"));
        assert!(stays("tauri://localhost/"));
        assert!(stays("http://tauri.localhost/"));

        assert!(!stays("http://kolla.example/"));
        assert!(!stays("https://kolla.example.evil.test/"));
        assert!(!stays("https://kolla.example@evil.test/"));
        assert!(!stays("file:///etc/hosts"));
        assert!(!stays("data:text/html,hi"));
    }
}
