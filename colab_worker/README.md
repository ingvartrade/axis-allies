# Google Colab Heavy Worker (Optional)

Base gameplay, Monte Carlo combat, and 1–5 minute local strategic advice all run locally without Colab.
Use this worker when you want long batch simulations or heuristic weight tuning (`EvalWeights`) on Google Colab with automatic checkpoint resume.

## Usage
1. In the web app, open **Settings (⚙) → Скачать JSON** to export `GameState`.
2. Run locally for quick verification:
   ```powershell
   python colab_worker/worker.py --state sample_state.json --checkpoint colab_worker/ckpt.json --iterations 60 --checkpoint-every 20
   ```
3. Or upload `colab_worker/axis_allies_colab_worker.ipynb` + `colab_worker/worker.py` to Google Colab and mount Google Drive for persistent checkpoints.
