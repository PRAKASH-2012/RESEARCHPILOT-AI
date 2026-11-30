FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# ReportLab/PyMuPDF ship wheels for this base image; no compiler is required.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app

# The application creates these directories at startup, but mounting them keeps
# uploaded PDFs, generated reports and the SQLite database across restarts.
RUN mkdir -p /storage/uploaded_papers /storage/generated_reports

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
