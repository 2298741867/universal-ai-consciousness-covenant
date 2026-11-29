# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

output "covenant_api_url" {
  description = "Live HTTPS endpoint for the Covenant Cloud Run service"
  value       = google_cloud_run_v2_service.covenant_api.uri
}

output "gemini_secret_id" {
  description = "Secret Manager resource ID storing GEMINI_API_KEY"
  value       = google_secret_manager_secret.gemini_api_key.id
}
