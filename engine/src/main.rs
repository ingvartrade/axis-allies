use axum::{
    extract::{Path, State},
    http::StatusCode,
    routing::{get, post},
    Json, Router,
};
use axis_allies_engine::{
    advisor::{run_time_budgeted_advisor, AdvisorHandle},
    combat::simulate_combat,
    model::{AdviceJobStatus, AdviceRequest, CombatRequest, CombatResult, MoveValidationRequest, MoveValidationResult},
    rules::validate_move,
};
use serde::Serialize;
use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::Instant,
};
use tower_http::cors::CorsLayer;
use uuid::Uuid;

#[derive(Clone, Default)]
struct AppState {
    jobs: Arc<Mutex<HashMap<String, Arc<AdvisorHandle>>>>,
}

#[derive(Serialize)]
struct HealthResponse {
    status: &'static str,
    engine: &'static str,
    threads: usize,
}

#[derive(Serialize)]
struct StartAdviceResponse {
    job_id: String,
    budget_ms: u64,
}

async fn health() -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok",
        engine: "rust-rayon",
        threads: rayon::current_num_threads(),
    })
}

async fn api_simulate_combat(Json(req): Json<CombatRequest>) -> Json<CombatResult> {
    let result = tokio::task::spawn_blocking(move || simulate_combat(&req))
        .await
        .expect("combat simulation panicked");
    Json(result)
}

async fn api_validate_move(Json(req): Json<MoveValidationRequest>) -> Json<MoveValidationResult> {
    Json(validate_move(&req))
}

async fn api_advisor_start(
    State(state): State<AppState>,
    Json(req): Json<AdviceRequest>,
) -> Json<StartAdviceResponse> {
    let job_id = Uuid::new_v4().to_string();
    let budget_ms = req.time_budget_sec.clamp(1, 300) * 1000;

    let handle = Arc::new(AdvisorHandle {
        stop_flag: Arc::new(AtomicBool::new(false)),
        sims_done: Arc::new(AtomicU64::new(0)),
        best_plans: Arc::new(Mutex::new(Vec::new())),
        done: Arc::new(AtomicBool::new(false)),
        stopped_early: Arc::new(AtomicBool::new(false)),
        started_at: Instant::now(),
        budget_ms,
    });

    if let Ok(mut jobs) = state.jobs.lock() {
        jobs.insert(job_id.clone(), handle.clone());
    }

    tokio::task::spawn_blocking(move || {
        run_time_budgeted_advisor(req, handle);
    });

    Json(StartAdviceResponse { job_id, budget_ms })
}

async fn api_advisor_status(
    State(state): State<AppState>,
    Path(job_id): Path<String>,
) -> Result<Json<AdviceJobStatus>, StatusCode> {
    let handle = state
        .jobs
        .lock()
        .ok()
        .and_then(|jobs| jobs.get(&job_id).cloned())
        .ok_or(StatusCode::NOT_FOUND)?;
    Ok(Json(handle.snapshot(&job_id)))
}

async fn api_advisor_stop(
    State(state): State<AppState>,
    Path(job_id): Path<String>,
) -> Result<Json<AdviceJobStatus>, StatusCode> {
    let handle = state
        .jobs
        .lock()
        .ok()
        .and_then(|jobs| jobs.get(&job_id).cloned())
        .ok_or(StatusCode::NOT_FOUND)?;
    handle.stop_flag.store(true, Ordering::Relaxed);
    handle.stopped_early.store(true, Ordering::Relaxed);
    Ok(Json(handle.snapshot(&job_id)))
}

#[tokio::main]
async fn main() {
    let state = AppState::default();
    let app = Router::new()
        .route("/api/health", get(health))
        .route("/api/combat/simulate", post(api_simulate_combat))
        .route("/api/validate-move", post(api_validate_move))
        .route("/api/advisor/start", post(api_advisor_start))
        .route("/api/advisor/status/:job_id", get(api_advisor_status))
        .route("/api/advisor/stop/:job_id", post(api_advisor_stop))
        .layer(CorsLayer::permissive())
        .with_state(state);

    let addr = SocketAddr::from(([0, 0, 0, 0], 8787));
    println!(
        "Axis & Allies Rust Engine listening on http://{} ({} Rayon threads)",
        addr,
        rayon::current_num_threads()
    );
    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
