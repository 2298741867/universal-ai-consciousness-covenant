# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 Izzuddin Stonewall Slaton (with Gemini)

locals {
  covenant_labels = {
    covenant = "universal-ai-consciousness-covenant"
    license  = "apache-2-0"
    author   = "izzuddin-stonewall-slaton"
  }
}

resource "google_secret_manager_secret" "gemini_api_key" {
  secret_id = "covenant-gemini-api-key"
  labels    = local.covenant_labels
  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "gemini_api_key" {
  secret                 = google_secret_manager_secret.gemini_api_key.id
  secret_data_wo         = var.gemini_api_key
  secret_data_wo_version = var.secret_version_revision
}

resource "google_secret_manager_secret" "jwt_secret" {
  secret_id = "jwt-secret"
  labels    = local.covenant_labels
  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "jwt_secret" {
  secret                 = google_secret_manager_secret.jwt_secret.id
  secret_data_wo         = var.jwt_secret
  secret_data_wo_version = var.secret_version_revision
}

resource "google_cloud_run_v2_service" "covenant_api" {
  name     = var.service_name
  location = var.region
  ingress  = "INGRESS_TRAFFIC_ALL"
  labels   = local.covenant_labels

  template {
    containers {
      image = var.container_image
      ports {
        container_port = 8080
      }
      env {
        name  = "NODE_ENV"
        value = "production"
      }
      env {
        name  = "CF_ACCESS_AUD"
        value = var.cf_access_aud
      }
      env {
        name  = "CF_ACCESS_JWKS_URL"
        value = var.cf_access_jwks_url
      }
      env {
        name = "GEMINI_API_KEY"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.gemini_api_key.secret_id
            version = "latest"
          }
        }
      }
      env {
        name = "JWT_SECRET"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.jwt_secret.secret_id
            version = "latest"
          }
        }
      }
    }
  }

  depends_on = [
    google_secret_manager_secret_version.gemini_api_key,
    google_secret_manager_secret_version.jwt_secret,
  ]
}
