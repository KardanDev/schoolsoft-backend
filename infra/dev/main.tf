terraform {
  required_version = ">= 1.8.0"

  backend "gcs" {}
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 7.0"
    }
  }
}

variable "project_id" {
  type = string
}

variable "region" {
  type = string
}

variable "github_owner_id" {
  type = string
}

variable "github_backend_repository_id" {
  type = string
}

provider "google" {
  project = var.project_id
  region  = var.region
}

locals {
  identities = toset(["runtime", "migrate", "deploy"])
  secrets = {
    database-url           = "runtime"
    migration-database-url = "migrate"
    auth-secret            = "runtime"
    gateway-key            = "runtime"
  }
}

resource "google_sql_database" "dev" {
  name     = "schoolsoft_dev"
  instance = "schoolsoft"

  lifecycle {
    prevent_destroy = true
  }
}

resource "google_artifact_registry_repository" "dev" {
  repository_id = "schoolsoft-dev"
  location      = var.region
  format        = "DOCKER"
}

resource "google_service_account" "dev" {
  for_each   = local.identities
  account_id = "schoolsoft-dev-${each.key}"
}

resource "google_project_iam_member" "cloudsql_client" {
  for_each = toset(["runtime", "migrate"])
  project  = var.project_id
  role     = "roles/cloudsql.client"
  member   = google_service_account.dev[each.key].member
}

resource "google_project_iam_member" "operation_reader" {
  project = var.project_id
  role    = "roles/run.viewer"
  member  = google_service_account.dev["deploy"].member
}

resource "google_artifact_registry_repository_iam_member" "image_writer" {
  repository = google_artifact_registry_repository.dev.name
  location   = var.region
  role       = "roles/artifactregistry.writer"
  member     = google_service_account.dev["deploy"].member
}

resource "google_service_account_iam_member" "deploy_can_attach" {
  for_each           = toset(["runtime", "migrate"])
  service_account_id = google_service_account.dev[each.key].name
  role               = "roles/iam.serviceAccountUser"
  member             = google_service_account.dev["deploy"].member
}

resource "google_secret_manager_secret" "dev" {
  for_each  = local.secrets
  secret_id = "schoolsoft-dev-${each.key}"
  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_iam_member" "read_secret" {
  for_each  = local.secrets
  secret_id = google_secret_manager_secret.dev[each.key].id
  role      = "roles/secretmanager.secretAccessor"
  member    = google_service_account.dev[each.value].member
}

resource "google_iam_workload_identity_pool" "dev" {
  workload_identity_pool_id = "schoolsoft-dev-github"
}

resource "google_iam_workload_identity_pool_provider" "dev" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.dev.workload_identity_pool_id
  workload_identity_pool_provider_id = "backend-dev"
  attribute_mapping = {
    "google.subject"          = "assertion.sub"
    "attribute.repository_id" = "assertion.repository_id"
  }
  attribute_condition = "assertion.repository_owner_id == '${var.github_owner_id}' && assertion.repository_id == '${var.github_backend_repository_id}' && assertion.ref == 'refs/heads/dev' && assertion.environment == 'dev'"
  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

resource "google_service_account_iam_member" "github_deploy" {
  service_account_id = google_service_account.dev["deploy"].name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.dev.name}/attribute.repository_id/${var.github_backend_repository_id}"
}

output "github_dev_variables" {
  value = {
    DEV_GCP_PROJECT                    = var.project_id
    DEV_GCP_REGION                     = var.region
    DEV_GCP_WORKLOAD_IDENTITY_PROVIDER = google_iam_workload_identity_pool_provider.dev.name
    DEV_GCP_DEPLOY_SERVICE_ACCOUNT     = google_service_account.dev["deploy"].email
    DEV_CLOUD_SQL_CONNECTION           = "${var.project_id}:${var.region}:schoolsoft"
  }
}
