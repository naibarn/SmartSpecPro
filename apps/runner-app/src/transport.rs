use std::collections::VecDeque;
use std::net::{TcpStream, ToSocketAddrs};
#[cfg(debug_assertions)]
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use crate::device_proof::{canonical_json_bytes, endpoint_path, DeviceProofSigner};
use crate::protocol::{AckState, Envelope};

#[cfg(debug_assertions)]
static CERTIFICATION_ACK_DROPPED: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TransportMode {
    WssFastPath,
    HttpsDurableFallback,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ControlEndpoint {
    pub wss_url: String,
    pub https_url: String,
    control_plane_origin: String,
}

impl ControlEndpoint {
    pub fn from_control_url(control_url: &str) -> Result<Self, String> {
        let trimmed = control_url.trim_end_matches('/');
        let (https_url, wss_url, control_plane_origin) =
            if let Some(rest) = trimmed.strip_prefix("https://") {
                let authority = rest.split('/').next().unwrap_or_default();
                if authority.is_empty() || authority.contains('@') {
                    return Err("RUNNER_CONTROL_URL_INVALID_AUTHORITY".into());
                }
                (
                    trimmed.to_string(),
                    format!("wss://{rest}"),
                    format!("https://{authority}"),
                )
            } else if let Some(rest) = trimmed.strip_prefix("http://") {
                let authority = rest.split('/').next().unwrap_or_default();
                if !is_loopback_authority(authority) {
                    return Err("RUNNER_CONTROL_URL_MUST_USE_HTTPS".into());
                }
                (
                    trimmed.to_string(),
                    format!("ws://{rest}"),
                    format!("http://{authority}"),
                )
            } else {
                return Err("RUNNER_CONTROL_URL_MUST_USE_HTTPS_SCHEME".into());
            };
        if https_url.contains('?')
            || https_url.contains('#')
            || wss_url.contains('?')
            || wss_url.contains('#')
        {
            return Err("RUNNER_CONTROL_URL_MUST_NOT_CONTAIN_CREDENTIAL_QUERY".into());
        }
        Ok(Self {
            wss_url,
            https_url,
            control_plane_origin,
        })
    }

    pub fn control_plane_origin(&self) -> &str {
        &self.control_plane_origin
    }
}

fn is_loopback_authority(authority: &str) -> bool {
    if authority.is_empty() || authority.contains('@') {
        return false;
    }
    let host = if authority.starts_with('[') {
        authority
            .split(']')
            .next()
            .unwrap_or_default()
            .trim_start_matches('[')
    } else {
        authority
            .rsplit_once(':')
            .filter(|(_, port)| {
                !port.is_empty() && port.chars().all(|value| value.is_ascii_digit())
            })
            .map(|(host, _)| host)
            .unwrap_or(authority)
    };
    matches!(host, "localhost" | "127.0.0.1" | "::1")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TransportError {
    Unavailable,
    Idle,
    Unauthorized(u16),
    Protocol,
    Rejected,
    HttpRejected(u16),
    CredentialStoreUnavailable,
    CredentialBindingMismatch,
    CredentialInvalid,
}

fn classify_http_status(status: u16) -> Option<TransportError> {
    if (200..300).contains(&status) {
        return None;
    }
    Some(if status == 401 || status == 403 {
        TransportError::Unauthorized(status)
    } else {
        TransportError::HttpRejected(status)
    })
}

fn classify_wss_handshake_status(status: u16) -> TransportError {
    classify_http_status(status).unwrap_or(TransportError::Protocol)
}

pub trait ControlTransport {
    fn send_wss(&mut self, endpoint: &str, event: &Envelope) -> Result<AckState, TransportError>;
    fn send_https(&mut self, endpoint: &str, event: &Envelope) -> Result<AckState, TransportError>;
}

/// Production blocking transport. It sends only redacted protocol envelopes and keeps the
/// bearer credential in memory; the credential is never part of an endpoint or a journal event.
pub struct NativeControlTransport {
    access_token: String,
    timeout: Duration,
    device_proof: Option<DeviceProofSigner>,
    wss_socket: Option<tungstenite::WebSocket<tungstenite::stream::MaybeTlsStream<TcpStream>>>,
    wss_endpoint: Option<String>,
    wss_auth_acknowledged: bool,
    pending_server_messages: VecDeque<serde_json::Value>,
}

impl NativeControlTransport {
    pub fn new(access_token: impl Into<String>, timeout: Duration) -> Result<Self, String> {
        let access_token = access_token.into();
        if access_token.trim().is_empty() || timeout.is_zero() || timeout > Duration::from_secs(30)
        {
            return Err("RUNNER_CONTROL_TRANSPORT_CONFIGURATION_INVALID".into());
        }
        Ok(Self {
            access_token,
            timeout,
            device_proof: None,
            wss_socket: None,
            wss_endpoint: None,
            wss_auth_acknowledged: false,
            pending_server_messages: VecDeque::new(),
        })
    }

    pub fn with_device_proof(
        access_token: impl Into<String>,
        timeout: Duration,
        device_proof: Option<DeviceProofSigner>,
    ) -> Result<Self, String> {
        let mut transport = Self::new(access_token, timeout)?;
        transport.device_proof = device_proof;
        Ok(transport)
    }

    /// Replace the bearer and its matching device proof as one operation.
    /// A socket authenticated with the previous token is always discarded.
    pub fn replace_credentials(
        &mut self,
        access_token: impl Into<String>,
        device_proof: Option<DeviceProofSigner>,
    ) -> Result<bool, String> {
        let access_token = access_token.into();
        if access_token.trim().is_empty() {
            return Err("RUNNER_ACCESS_TOKEN_REQUIRED_FOR_CONTROL".into());
        }
        if self.access_token == access_token {
            return Ok(false);
        }
        self.access_token = access_token;
        self.device_proof = device_proof;
        self.wss_socket = None;
        self.wss_endpoint = None;
        self.wss_auth_acknowledged = false;
        self.pending_server_messages.clear();
        Ok(true)
    }

    pub fn wss_auth_acknowledged(&self) -> bool {
        self.wss_auth_acknowledged
    }

    pub fn close_wss(&mut self) {
        self.wss_socket = None;
        self.wss_auth_acknowledged = false;
    }

    pub fn receive_server_message(&mut self) -> Result<serde_json::Value, TransportError> {
        if let Some(message) = self.pending_server_messages.pop_front() {
            return Ok(message);
        }
        let socket = self
            .wss_socket
            .as_mut()
            .ok_or(TransportError::Unavailable)?;
        let message = match socket.read() {
            Ok(message) => message,
            Err(tungstenite::Error::Io(error))
                if matches!(
                    error.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) =>
            {
                return Err(TransportError::Idle)
            }
            Err(error) => {
                eprintln!("runner WSS server-message read failed: {error:?}");
                self.wss_socket = None;
                return Err(TransportError::Unavailable);
            }
        };
        match message {
            tungstenite::Message::Text(text) => {
                serde_json::from_str(text.as_ref()).map_err(|_| TransportError::Protocol)
            }
            tungstenite::Message::Binary(bytes) => {
                serde_json::from_slice(&bytes).map_err(|_| TransportError::Protocol)
            }
            tungstenite::Message::Ping(payload) => {
                if let Some(socket) = self.wss_socket.as_mut() {
                    socket
                        .send(tungstenite::Message::Pong(payload))
                        .map_err(|_| TransportError::Unavailable)?;
                }
                self.receive_server_message()
            }
            tungstenite::Message::Pong(_) => self.receive_server_message(),
            tungstenite::Message::Close(frame) => {
                eprintln!("runner WSS server closed control channel: {frame:?}");
                self.wss_socket = None;
                Err(TransportError::Unavailable)
            }
            _ => Err(TransportError::Protocol),
        }
    }

    fn connect_wss(
        &self,
        endpoint: &str,
    ) -> Result<
        tungstenite::WebSocket<tungstenite::stream::MaybeTlsStream<TcpStream>>,
        TransportError,
    > {
        let uri: tungstenite::http::Uri = endpoint.parse().map_err(|_| TransportError::Protocol)?;
        let host = uri.host().ok_or(TransportError::Protocol)?.to_string();
        let port = uri.port_u16().unwrap_or(if uri.scheme_str() == Some("ws") {
            80
        } else {
            443
        });
        let address = (host.as_str(), port)
            .to_socket_addrs()
            .map_err(|error| {
                eprintln!("runner WSS DNS lookup failed: {error:?}");
                TransportError::Unavailable
            })?
            .find_map(
                |address| match TcpStream::connect_timeout(&address, self.timeout) {
                    Ok(stream) => Some(stream),
                    Err(error) => {
                        eprintln!("runner WSS TCP connect failed for {address}: {error:?}");
                        None
                    }
                },
            )
            .ok_or(TransportError::Unavailable)?;
        address
            .set_read_timeout(Some(self.timeout))
            .map_err(|_| TransportError::Unavailable)?;
        address
            .set_write_timeout(Some(self.timeout))
            .map_err(|_| TransportError::Unavailable)?;
        let mut request = tungstenite::http::Request::builder()
            .method("GET")
            .uri(endpoint)
            .header(
                "Host",
                uri.authority().ok_or(TransportError::Protocol)?.as_str(),
            )
            .header("Connection", "Upgrade")
            .header("Upgrade", "websocket")
            .header("Sec-WebSocket-Version", "13")
            .header(
                "Sec-WebSocket-Key",
                tungstenite::handshake::client::generate_key(),
            )
            .header("Authorization", format!("Bearer {}", self.access_token))
            .header(
                "X-SmartAIHub-Runner-Protocol",
                crate::protocol::PROTOCOL_VERSION,
            );
        if let Some(proof) = &self.device_proof {
            let headers = proof
                .headers(
                    "GET",
                    &endpoint_path(endpoint).map_err(|_| TransportError::Protocol)?,
                    b"{}",
                )
                .map_err(|_| TransportError::Protocol)?;
            request = request
                .header("X-Runner-Device-Id", headers.device_id)
                .header("X-Runner-Device-Public-Key", headers.public_key)
                .header("X-Runner-Machine-Fingerprint", headers.machine_fingerprint)
                .header("X-Runner-Device-Nonce", headers.nonce)
                .header("X-Runner-Device-Timestamp", headers.timestamp)
                .header("X-Runner-Device-Signature", headers.signature)
                .header("X-Runner-Body-Sha256", headers.body_hash.clone());
        }
        let request = request.body(()).map_err(|_| TransportError::Protocol)?;
        let (mut socket, _) =
            tungstenite::client_tls(request, address).map_err(|error| match error {
                tungstenite::HandshakeError::Failure(tungstenite::Error::Http(response)) => {
                    let status = response.status().as_u16();
                    eprintln!("runner WSS handshake rejected with HTTP {status}");
                    classify_wss_handshake_status(status)
                }
                _ => {
                    eprintln!("runner WSS handshake failed with a transport error");
                    TransportError::Unavailable
                }
            })?;
        let handshake = socket.read().map_err(|error| {
            eprintln!("runner WSS handshake acknowledgement failed: {error:?}");
            TransportError::Unavailable
        })?;
        let handshake_ack = parse_ack_message(handshake).map_err(|error| {
            eprintln!("runner WSS handshake acknowledgement protocol error: {error:?}");
            error
        })?;
        if handshake_ack != AckState::Accepted {
            return Err(TransportError::Protocol);
        }
        Ok(socket)
    }
}

impl ControlTransport for NativeControlTransport {
    fn send_wss(&mut self, endpoint: &str, event: &Envelope) -> Result<AckState, TransportError> {
        if self.wss_endpoint.as_deref() != Some(endpoint) {
            self.wss_socket = None;
            self.wss_endpoint = Some(endpoint.to_string());
            self.wss_auth_acknowledged = false;
            self.pending_server_messages.clear();
        }
        let mut socket = match self.wss_socket.take() {
            Some(socket) => socket,
            None => {
                let socket = self.connect_wss(endpoint)?;
                self.wss_auth_acknowledged = true;
                socket
            }
        };
        socket
            .send(tungstenite::Message::Text(
                serde_json::to_string(event)
                    .map_err(|_| TransportError::Protocol)?
                    .into(),
            ))
            .map_err(|error| {
                eprintln!("runner WSS event send failed: {error:?}");
                self.wss_socket = None;
                self.wss_auth_acknowledged = false;
                TransportError::Unavailable
            })?;
        let ack_deadline = Instant::now() + self.timeout;
        let ack = loop {
            let remaining = ack_deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                self.wss_socket = None;
                self.wss_auth_acknowledged = false;
                return Err(TransportError::Unavailable);
            }
            let message = match read_wss_message_with_retry(remaining, || socket.read()) {
                Ok(message) => message,
                Err(error) => {
                    self.wss_socket = None;
                    self.wss_auth_acknowledged = false;
                    return Err(error);
                }
            };
            match parse_ack_or_server_message(message) {
                Ok(ControlResponse::Ack(ack)) => break ack,
                Ok(ControlResponse::ServerMessage(message)) => {
                    self.pending_server_messages.push_back(message);
                }
                Ok(ControlResponse::Ping(payload)) => {
                    if socket
                        .send(tungstenite::Message::Pong(payload.into()))
                        .is_err()
                    {
                        self.wss_socket = None;
                        self.wss_auth_acknowledged = false;
                        return Err(TransportError::Unavailable);
                    }
                }
                Ok(ControlResponse::Ignore) => {}
                Err(error) => {
                    self.wss_socket = None;
                    self.wss_auth_acknowledged = false;
                    return Err(error);
                }
            }
        };
        // Debug-only lost-ACK injection for deterministic loopback
        // certification. This cannot be enabled in release builds.
        #[cfg(debug_assertions)]
        if event
            .payload
            .get("type")
            .and_then(serde_json::Value::as_str)
            == Some("runner.job.receipt")
            && event
                .payload
                .get("receipt")
                .and_then(|receipt| receipt.get("eventType"))
                .and_then(serde_json::Value::as_str)
                == Some("EXECUTION_COMPLETED")
            && std::env::var("SAH_RUNNER_CERTIFICATION_ADAPTER").as_deref() == Ok("deterministic")
            && std::env::var("SAH_RUNNER_TEST_DROP_RECEIPT_ACK_ONCE").as_deref() == Ok("true")
            && (endpoint.starts_with("ws://127.0.0.1:")
                || endpoint.starts_with("ws://localhost:")
                || endpoint.starts_with("ws://[::1]:"))
            && !CERTIFICATION_ACK_DROPPED.swap(true, Ordering::SeqCst)
        {
            self.wss_socket = None;
            return Err(TransportError::Unavailable);
        }
        self.wss_socket = Some(socket);
        Ok(ack)
    }

    fn send_https(&mut self, endpoint: &str, event: &Envelope) -> Result<AckState, TransportError> {
        let agent = ureq::Agent::config_builder()
            .timeout_global(Some(self.timeout))
            .http_status_as_error(false)
            .build()
            .new_agent();
        let body = canonical_json_bytes(event).map_err(|_| TransportError::Protocol)?;
        let mut request = agent
            .post(endpoint)
            .header("Authorization", format!("Bearer {}", self.access_token))
            .header("Content-Type", "application/json")
            .header(
                "X-SmartAIHub-Runner-Protocol",
                crate::protocol::PROTOCOL_VERSION,
            );
        if let Some(proof) = &self.device_proof {
            let headers = proof
                .headers(
                    "POST",
                    &endpoint_path(endpoint).map_err(|_| TransportError::Protocol)?,
                    &body,
                )
                .map_err(|_| TransportError::Protocol)?;
            request = request
                .header("X-Runner-Device-Id", headers.device_id)
                .header("X-Runner-Device-Public-Key", headers.public_key)
                .header("X-Runner-Machine-Fingerprint", headers.machine_fingerprint)
                .header("X-Runner-Device-Nonce", headers.nonce)
                .header("X-Runner-Device-Timestamp", headers.timestamp)
                .header("X-Runner-Device-Signature", headers.signature)
                .header("X-Runner-Body-Sha256", headers.body_hash.clone());
        }
        let response = request
            .send(&body)
            .map_err(|_| TransportError::Unavailable)?;
        if let Some(error) = classify_http_status(response.status().as_u16()) {
            return Err(error);
        }
        let mut body = response.into_body();
        let payload = body
            .with_config()
            .limit(64 * 1024)
            .read_to_string()
            .map_err(|_| TransportError::Protocol)?;
        parse_ack_payload(&payload)
    }
}

fn read_wss_message_with_retry<F>(
    timeout: Duration,
    mut read: F,
) -> Result<tungstenite::Message, TransportError>
where
    F: FnMut() -> Result<tungstenite::Message, tungstenite::Error>,
{
    let deadline = Instant::now() + timeout;
    loop {
        match read() {
            Ok(message) => return Ok(message),
            Err(tungstenite::Error::Io(error))
                if matches!(
                    error.kind(),
                    std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut
                ) && Instant::now() < deadline =>
            {
                std::thread::sleep(Duration::from_millis(10));
            }
            Err(error) => {
                eprintln!("runner WSS event acknowledgement failed: {error:?}");
                return Err(TransportError::Unavailable);
            }
        }
    }
}

fn parse_ack_message(message: tungstenite::Message) -> Result<AckState, TransportError> {
    match message {
        tungstenite::Message::Text(text) => parse_ack_payload(text.as_ref()),
        tungstenite::Message::Binary(bytes) => {
            let payload = std::str::from_utf8(&bytes).map_err(|_| TransportError::Protocol)?;
            parse_ack_payload(payload)
        }
        tungstenite::Message::Close(frame) => {
            eprintln!(
                "runner control ack received close frame: code={:?} reason_len={}",
                frame.as_ref().map(|close| close.code),
                frame.as_ref().map_or(0, |close| close.reason.len()),
            );
            Err(TransportError::Protocol)
        }
        tungstenite::Message::Ping(payload) => {
            eprintln!(
                "runner control ack received unexpected ping: payload_len={}",
                payload.len()
            );
            Err(TransportError::Protocol)
        }
        tungstenite::Message::Pong(payload) => {
            eprintln!(
                "runner control ack received unexpected pong: payload_len={}",
                payload.len()
            );
            Err(TransportError::Protocol)
        }
        tungstenite::Message::Frame(_) => {
            eprintln!("runner control ack received unexpected raw frame");
            Err(TransportError::Protocol)
        }
    }
}

enum ControlResponse {
    Ack(AckState),
    ServerMessage(serde_json::Value),
    Ping(Vec<u8>),
    Ignore,
}

fn parse_ack_or_server_message(
    message: tungstenite::Message,
) -> Result<ControlResponse, TransportError> {
    match message {
        tungstenite::Message::Text(text) => parse_ack_or_server_payload(text.as_ref()),
        tungstenite::Message::Binary(bytes) => {
            let payload = std::str::from_utf8(&bytes).map_err(|_| TransportError::Protocol)?;
            parse_ack_or_server_payload(payload)
        }
        tungstenite::Message::Ping(payload) => Ok(ControlResponse::Ping(payload.to_vec())),
        tungstenite::Message::Pong(_) => Ok(ControlResponse::Ignore),
        tungstenite::Message::Close(_) => Err(TransportError::Unavailable),
        tungstenite::Message::Frame(_) => Err(TransportError::Protocol),
    }
}

fn parse_ack_or_server_payload(payload: &str) -> Result<ControlResponse, TransportError> {
    let value: serde_json::Value =
        serde_json::from_str(payload).map_err(|_| TransportError::Protocol)?;
    if value.get("protocolVersion").is_some() {
        let envelope: Envelope =
            serde_json::from_value(value.clone()).map_err(|_| TransportError::Protocol)?;
        envelope.validate().map_err(|_| TransportError::Protocol)?;
        return Ok(ControlResponse::ServerMessage(value));
    }
    parse_ack_payload(payload).map(ControlResponse::Ack)
}

fn parse_ack_payload(payload: &str) -> Result<AckState, TransportError> {
    let value: serde_json::Value =
        serde_json::from_str(payload).map_err(|_| TransportError::Protocol)?;
    let Some(state) = value
        .get("ackState")
        .or_else(|| value.get("ack_state"))
        .and_then(serde_json::Value::as_str)
    else {
        let keys = value
            .as_object()
            .map(|object| object.keys().cloned().collect::<Vec<_>>())
            .unwrap_or_default();
        eprintln!(
            "runner control ack missing ackState: keys={keys:?} error={:?} reason={:?}",
            value.get("error").and_then(serde_json::Value::as_str),
            value.get("reason").and_then(serde_json::Value::as_str),
        );
        return Err(TransportError::Protocol);
    };
    if state == "rejected" {
        let safe_reason = value
            .get("reason")
            .or_else(|| value.get("errorCode"))
            .and_then(serde_json::Value::as_str)
            .filter(|reason| {
                !reason.is_empty()
                    && reason.len() <= 100
                    && reason.chars().all(|character| {
                        character.is_ascii_uppercase()
                            || character.is_ascii_digit()
                            || character == '_'
                    })
            })
            .unwrap_or("RUNNER_EVENT_REJECTED");
        eprintln!("runner control event rejected: safe_reason={safe_reason}");
    }
    match state {
        "accepted" => Ok(AckState::Accepted),
        "applied" => Ok(AckState::Applied),
        "duplicate" => Ok(AckState::Duplicate),
        "rejected" => Ok(AckState::Rejected),
        "unknown" => Ok(AckState::Unknown),
        "out_of_order" => Ok(AckState::OutOfOrder),
        _ => {
            eprintln!("runner control ack has unknown ackState: {state}");
            Err(TransportError::Protocol)
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReconciliationReport {
    pub reason: String,
    pub last_sent_sequence: Option<u64>,
    pub pending_events: usize,
    pub unknown_active_scopes: bool,
}

#[derive(Debug, Clone)]
pub struct TransportCoordinator {
    endpoint: ControlEndpoint,
    mode: TransportMode,
    pending: VecDeque<Envelope>,
    last_sent_sequence: Option<u64>,
    retry_attempt: u32,
    max_pending: usize,
    unknown_active_scopes: bool,
}

impl TransportCoordinator {
    pub fn new(endpoint: ControlEndpoint, max_pending: usize) -> Result<Self, String> {
        if max_pending == 0 || max_pending > 1024 {
            return Err("RUNNER_TRANSPORT_PENDING_LIMIT_INVALID".into());
        }
        Ok(Self {
            endpoint,
            mode: TransportMode::WssFastPath,
            pending: VecDeque::new(),
            last_sent_sequence: None,
            retry_attempt: 0,
            max_pending,
            unknown_active_scopes: false,
        })
    }

    pub fn mode(&self) -> TransportMode {
        self.mode
    }

    pub fn enqueue(&mut self, event: Envelope) -> Result<(), String> {
        event.validate()?;
        if self
            .pending
            .iter()
            .any(|queued| queued.idempotency_key == event.idempotency_key)
        {
            return Ok(());
        }
        if self.pending.len() >= self.max_pending {
            return Err("RUNNER_TRANSPORT_QUEUE_FULL".into());
        }
        self.pending.push_back(event);
        Ok(())
    }

    pub fn mark_network_lost(&mut self) {
        self.mode = TransportMode::HttpsDurableFallback;
        self.unknown_active_scopes = true;
    }

    pub fn mark_reconnected(&mut self) {
        self.mode = TransportMode::WssFastPath;
        self.retry_attempt = 0;
    }

    pub fn next_backoff_ms(&mut self) -> u64 {
        let delay = 250_u64.saturating_mul(2_u64.saturating_pow(self.retry_attempt.min(6)));
        self.retry_attempt = self.retry_attempt.saturating_add(1);
        delay.min(30_000)
    }

    pub fn reconcile(&mut self, reason: impl Into<String>) -> ReconciliationReport {
        ReconciliationReport {
            reason: reason.into(),
            last_sent_sequence: self.last_sent_sequence,
            pending_events: self.pending.len(),
            unknown_active_scopes: self.unknown_active_scopes,
        }
    }

    pub fn flush_one<T: ControlTransport>(
        &mut self,
        transport: &mut T,
    ) -> Result<Option<AckState>, TransportError> {
        let Some(event) = self.pending.front().cloned() else {
            return Ok(None);
        };
        let result = match self.mode {
            TransportMode::WssFastPath => transport.send_wss(&self.endpoint.wss_url, &event),
            TransportMode::HttpsDurableFallback => {
                transport.send_https(&self.endpoint.https_url, &event)
            }
        };
        match result {
            Ok(ack)
                if matches!(
                    ack,
                    AckState::Accepted | AckState::Applied | AckState::Duplicate
                ) =>
            {
                self.last_sent_sequence = Some(event.sequence);
                self.pending.pop_front();
                Ok(Some(ack))
            }
            Ok(ack) => Ok(Some(ack)),
            Err(error @ TransportError::Unavailable) => {
                self.mark_network_lost();
                Err(error)
            }
            Err(error) => Err(error),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Error as IoError, ErrorKind};

    #[test]
    fn classifies_http_auth_and_server_failures_without_collapsing_them_into_network_loss() {
        assert_eq!(classify_http_status(200), None);
        assert_eq!(
            classify_http_status(401),
            Some(TransportError::Unauthorized(401))
        );
        assert_eq!(
            classify_http_status(403),
            Some(TransportError::Unauthorized(403))
        );
        assert_eq!(
            classify_http_status(409),
            Some(TransportError::HttpRejected(409))
        );
        assert_eq!(
            classify_http_status(503),
            Some(TransportError::HttpRejected(503))
        );
        assert_eq!(
            classify_wss_handshake_status(401),
            TransportError::Unauthorized(401)
        );
        assert_eq!(
            classify_wss_handshake_status(503),
            TransportError::HttpRejected(503)
        );
    }
    use crate::protocol::{Envelope, NodeKind};

    struct FakeTransport {
        wss_calls: usize,
        https_calls: usize,
        next: Result<AckState, TransportError>,
    }

    impl ControlTransport for FakeTransport {
        fn send_wss(&mut self, _: &str, _: &Envelope) -> Result<AckState, TransportError> {
            self.wss_calls += 1;
            self.next
        }

        fn send_https(&mut self, _: &str, _: &Envelope) -> Result<AckState, TransportError> {
            self.https_calls += 1;
            self.next
        }
    }

    fn event() -> Envelope {
        Envelope::new(
            NodeKind::LocalDevice,
            "runner-1",
            None,
            None,
            None,
            serde_json::json!({"event": "ready"}),
        )
    }

    #[test]
    fn falls_back_to_https_and_replays_idempotently_after_wss_loss() {
        let endpoint =
            ControlEndpoint::from_control_url("https://example.test/api/runners").unwrap();
        let mut coordinator = TransportCoordinator::new(endpoint, 4).unwrap();
        coordinator.enqueue(event()).unwrap();
        let mut transport = FakeTransport {
            wss_calls: 0,
            https_calls: 0,
            next: Err(TransportError::Unavailable),
        };
        assert_eq!(
            coordinator.flush_one(&mut transport),
            Err(TransportError::Unavailable)
        );
        assert_eq!(coordinator.mode(), TransportMode::HttpsDurableFallback);
        assert!(coordinator.reconcile("network_loss").unknown_active_scopes);
        transport.next = Ok(AckState::Duplicate);
        assert_eq!(
            coordinator.flush_one(&mut transport),
            Ok(Some(AckState::Duplicate))
        );
        assert_eq!(transport.wss_calls, 1);
        assert_eq!(transport.https_calls, 1);
    }

    #[test]
    fn rejects_credentials_in_control_url_and_deduplicates_queue() {
        assert!(
            ControlEndpoint::from_control_url("https://example.test/control?token=bad").is_err()
        );
        let endpoint = ControlEndpoint::from_control_url("https://example.test/control").unwrap();
        let mut coordinator = TransportCoordinator::new(endpoint, 1).unwrap();
        coordinator.enqueue(event()).unwrap();
        coordinator.enqueue(event()).unwrap();
        assert_eq!(coordinator.reconcile("restart").pending_events, 1);
        assert!(coordinator.next_backoff_ms() < coordinator.next_backoff_ms());
    }

    #[test]
    fn permits_loopback_http_control_plane_but_rejects_public_http() {
        let endpoint = ControlEndpoint::from_control_url("http://localhost:3000/api/runners")
            .expect("loopback development control plane should be supported");
        assert_eq!(endpoint.control_plane_origin(), "http://localhost:3000");
        assert!(ControlEndpoint::from_control_url("http://smartaihub.app/api/runners").is_err());
    }

    #[test]
    fn retries_transient_wss_ack_read_without_resending_the_envelope() {
        let mut attempts = 0;
        let message = read_wss_message_with_retry(Duration::from_millis(100), || {
            attempts += 1;
            if attempts < 3 {
                return Err(tungstenite::Error::Io(IoError::new(
                    ErrorKind::WouldBlock,
                    "test transient read readiness",
                )));
            }
            Ok(tungstenite::Message::Text(
                r#"{"ackState":"applied"}"#.into(),
            ))
        })
        .expect("a transient WSS read should be retried");

        assert_eq!(attempts, 3);
        assert_eq!(parse_ack_message(message), Ok(AckState::Applied));
    }

    #[test]
    fn buffers_server_command_received_before_event_ack() {
        use std::net::TcpListener;
        use std::thread;

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = format!(
            "ws://{}/api/runners/runner-1/control",
            listener.local_addr().unwrap()
        );
        let server = thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            let mut socket = tungstenite::accept(stream).unwrap();
            socket
                .send(tungstenite::Message::Text(
                    r#"{"ackState":"accepted"}"#.into(),
                ))
                .unwrap();
            let _event = socket.read().unwrap();
            let command = Envelope::new(
                NodeKind::LocalDevice,
                "runner-1",
                Some("job-1"),
                None,
                Some("lease-1"),
                serde_json::json!({ "type": "runner.job.command", "command": {} }),
            );
            let _ = socket.send(tungstenite::Message::Text(
                serde_json::to_string(&command).unwrap().into(),
            ));
            let _ = socket.send(tungstenite::Message::Text(
                r#"{"ackState":"applied"}"#.into(),
            ));
        });

        let mut transport = NativeControlTransport::new("token", Duration::from_secs(2)).unwrap();
        let send_result = transport.send_wss(&endpoint, &event());
        let received = send_result
            .as_ref()
            .ok()
            .and_then(|_| transport.receive_server_message().ok());
        server.join().unwrap();

        assert_eq!(send_result, Ok(AckState::Applied));
        assert_eq!(
            received.and_then(|message| message["payload"]["type"].as_str().map(str::to_owned)),
            Some("runner.job.command".to_string())
        );
    }

    #[test]
    fn active_transport_reauthenticates_after_credentials_are_rotated() {
        use std::net::TcpListener;
        use std::sync::{Arc, Mutex};
        use std::thread;

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = format!(
            "ws://{}/api/runners/control",
            listener.local_addr().unwrap()
        );
        let observed = Arc::new(Mutex::new(Vec::new()));
        let observed_by_server = Arc::clone(&observed);
        let server = thread::spawn(move || {
            for state in ["rejected", "rejected", "applied"] {
                let (stream, _) = listener.accept().unwrap();
                let observed = Arc::clone(&observed_by_server);
                let mut socket = tungstenite::accept_hdr(
                    stream,
                    move |request: &tungstenite::handshake::server::Request,
                          response: tungstenite::handshake::server::Response| {
                        observed.lock().unwrap().push(
                            request
                                .headers()
                                .get("authorization")
                                .and_then(|value| value.to_str().ok())
                                .unwrap_or_default()
                                .to_owned(),
                        );
                        Ok(response)
                    },
                )
                .unwrap();
                socket
                    .send(tungstenite::Message::Text(
                        r#"{"ackState":"accepted"}"#.into(),
                    ))
                    .unwrap();
                let _event = socket.read().unwrap();
                socket
                    .send(tungstenite::Message::Text(
                        format!(r#"{{"ackState":"{state}"}}"#).into(),
                    ))
                    .unwrap();
            }
        });

        let mut transport = NativeControlTransport::new("token-A", Duration::from_secs(2)).unwrap();
        assert_eq!(
            transport.send_wss(&endpoint, &event()),
            Ok(AckState::Rejected)
        );

        // Closing the socket alone must not be mistaken for credential rotation.
        transport.close_wss();
        assert_eq!(
            transport.send_wss(&endpoint, &event()),
            Ok(AckState::Rejected)
        );

        transport.replace_credentials("token-B", None).unwrap();
        assert_eq!(
            transport.send_wss(&endpoint, &event()),
            Ok(AckState::Applied)
        );
        server.join().unwrap();
        assert_eq!(
            *observed.lock().unwrap(),
            ["Bearer token-A", "Bearer token-A", "Bearer token-B"]
        );
    }
}
