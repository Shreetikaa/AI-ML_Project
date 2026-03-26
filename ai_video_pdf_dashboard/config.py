import os

BASE_DIR = os.path.abspath(os.path.dirname(__file__))

UPLOAD_FOLDER = os.path.join(BASE_DIR, "uploads")
RUNS_FOLDER = os.path.join(BASE_DIR, "runs")
DATA_FOLDER = os.path.join(BASE_DIR, "data")
KNOWLEDGE_BASE_FILE = os.path.join(DATA_FOLDER, "knowledge_base.json")

# Optional safety: limit upload size (adjust if needed)
# 50MB example:
MAX_CONTENT_LENGTH = 50 * 1024 * 1024
