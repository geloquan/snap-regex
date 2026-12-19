use laravel::testing::prelude::*;

#[laravel::test]
async fn the_api_reports_laravels_version(app: Application) {
    app.get("/api/version")
        .await
        .assert_ok()
        .assert_json(json!({ "laravel": laravel::VERSION }));
}

#[laravel::test]
async fn the_api_allows_the_tauri_desktop_origin(app: Application) {
    app.request(laravel::http::Method::OPTIONS, "/api/version")
        .header("origin", "http://tauri.localhost")
        .header("access-control-request-method", "GET")
        .await
        .assert_ok()
        .assert_header("access-control-allow-origin", "http://tauri.localhost");
}
