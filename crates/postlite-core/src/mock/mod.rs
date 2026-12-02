use std::sync::Arc;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;

use crate::Result;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MockRoute {
    pub name: String,
    pub method: String,
    pub path: String,
    pub status_code: u16,
    pub status_text: String,
    pub content_type: String,
    pub body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MockServerStatus {
    pub running: bool,
    pub port: u16,
    pub base_url: String,
    pub route_count: usize,
}

pub struct MockServerHandle {
    shutdown_tx: Option<oneshot::Sender<()>>,
    pub status: MockServerStatus,
}

impl MockServerHandle {
    pub fn stop(&mut self) {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
        self.status.running = false;
    }
}

fn normalize_path(raw: &str) -> String {
    let without_query = raw.split('?').next().unwrap_or(raw);
    let trimmed = without_query.trim_end_matches('/');
    if trimmed.is_empty() {
        "/".to_string()
    } else if trimmed.starts_with('/') {
        trimmed.to_string()
    } else {
        format!("/{}", trimmed)
    }
}

fn route_matches(route_path: &str, req_path: &str) -> bool {
    let rp = normalize_path(route_path);
    let qp = normalize_path(req_path);
    if rp == qp {
        return true;
    }
    let r_segs: Vec<&str> = rp.split('/').collect();
    let q_segs: Vec<&str> = qp.split('/').collect();
    if r_segs.len() != q_segs.len() {
        return false;
    }
    r_segs.iter().zip(q_segs.iter()).all(|(r, q)| {
        r == q
            || r.starts_with(':')
            || (r.starts_with("{{") && r.ends_with("}}"))
            || (r.starts_with('{') && r.ends_with('}'))
    })
}

pub async fn start_mock_server(port: u16, routes: Vec<MockRoute>) -> Result<MockServerHandle> {
    let listener = TcpListener::bind(("127.0.0.1", port)).await?;
    let actual_port = listener.local_addr()?.port();

    let route_count = routes.len();
    let shared_routes = Arc::new(routes);
    let (tx, mut rx) = oneshot::channel::<()>();

    tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = &mut rx => {
                    break;
                }
                accepted = listener.accept() => {
                    let Ok((mut socket, _)) = accepted else {
                        break;
                    };
                    let routes_ref = Arc::clone(&shared_routes);
                    tokio::spawn(async move {
                        let mut buf = [0u8; 8192];
                        let Ok(n) = socket.read(&mut buf).await else {
                            return;
                        };
                        if n == 0 {
                            return;
                        }
                        let req_text = String::from_utf8_lossy(&buf[..n]);
                        let first_line = req_text.lines().next().unwrap_or("");
                        let mut parts = first_line.split_whitespace();
                        let method = parts.next().unwrap_or("GET").to_uppercase();
                        let raw_path = parts.next().unwrap_or("/");
                        let req_path = normalize_path(raw_path);

                        if method == "OPTIONS" {
                            let resp = "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS\r\nAccess-Control-Allow-Headers: *\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
                            let _ = socket.write_all(resp.as_bytes()).await;
                            return;
                        }

                        if let Some(matched) = routes_ref.iter().find(|r| {
                            r.method.eq_ignore_ascii_case(&method) && route_matches(&r.path, &req_path)
                        }) {
                            let status_text = if matched.status_text.is_empty() {
                                "OK"
                            } else {
                                matched.status_text.as_str()
                            };
                            let ct = if matched.content_type.is_empty() {
                                "application/json"
                            } else {
                                matched.content_type.as_str()
                            };
                            let header = format!(
                                "HTTP/1.1 {} {}\r\nContent-Type: {}\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                                matched.status_code,
                                status_text,
                                ct,
                                matched.body.len()
                            );
                            let _ = socket.write_all(header.as_bytes()).await;
                            let _ = socket.write_all(matched.body.as_bytes()).await;
                        } else {
                            let err_body = serde_json::json!({
                                "error": "Mock route not found",
                                "method": method,
                                "path": req_path,
                            })
                            .to_string();
                            let header = format!(
                                "HTTP/1.1 404 Not Found\r\nContent-Type: application/json\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                                err_body.len()
                            );
                            let _ = socket.write_all(header.as_bytes()).await;
                            let _ = socket.write_all(err_body.as_bytes()).await;
                        }
                    });
                }
            }
        }
    });

    Ok(MockServerHandle {
        shutdown_tx: Some(tx),
        status: MockServerStatus {
            running: true,
            port: actual_port,
            base_url: format!("http://127.0.0.1:{}", actual_port),
            route_count,
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn serves_mock_routes_and_handles_dynamic_segments() {
        let mut handle = start_mock_server(
            0,
            vec![MockRoute {
                name: "Get User".to_string(),
                method: "GET".to_string(),
                path: "/api/users/:id".to_string(),
                status_code: 200,
                status_text: "OK".to_string(),
                content_type: "application/json".to_string(),
                body: r#"{"id":42,"name":"PostLite Mock"}"#.to_string(),
            }],
        )
        .await
        .expect("start mock server");

        let url = format!("{}/api/users/42?include=profile", handle.status.base_url);
        let res = reqwest::get(&url).await.expect("GET mock");
        assert_eq!(res.status().as_u16(), 200);
        let text = res.text().await.expect("body");
        assert!(text.contains("PostLite Mock"));

        handle.stop();
        assert!(!handle.status.running);
    }
}
