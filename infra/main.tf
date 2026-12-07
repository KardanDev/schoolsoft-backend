terraform {
  required_version = ">= 1.8.0"

  backend "gcs" {}
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.12"
    }
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

resource "google_project_service" "schoolsoft" {
  for_each = toset([
    "artifactregistry.googleapis.com",
    "compute.googleapis.com",
    "iam.googleapis.com",
    "iamcredentials.googleapis.com",
    "redis.googleapis.com",
    "run.googleapis.com",
    "secretmanager.googleapis.com",
    "sqladmin.googleapis.com",
    "sts.googleapis.com",
  ])
  service            = each.key
  disable_on_destroy = false
}

resource "google_compute_network" "schoolsoft" {
  name                    = "schoolsoft"
  auto_create_subnetworks = false
  depends_on              = [google_project_service.schoolsoft]
}

resource "google_compute_subnetwork" "run" {
  name          = "schoolsoft-run"
  network       = google_compute_network.schoolsoft.id
  ip_cidr_range = var.run_subnet_cidr
}

resource "google_sql_database_instance" "schoolsoft" {
  name                = "schoolsoft"
  database_version    = "POSTGRES_17"
  deletion_protection = true

  settings {
    edition                     = "ENTERPRISE"
    tier                        = var.postgres_tier
    availability_type           = var.postgres_availability
    disk_autoresize             = true
    deletion_protection_enabled = true
    connector_enforcement       = "REQUIRED"

    backup_configuration {
      enabled                        = true
      point_in_time_recovery_enabled = true
    }

    ip_configuration {
      ipv4_enabled = true
      ssl_mode     = "ENCRYPTED_ONLY"
    }
  }

  depends_on = [google_project_service.schoolsoft]
}

resource "google_sql_database" "schoolsoft" {
  name     = "schoolsoft"
  instance = google_sql_database_instance.schoolsoft.name
}

resource "google_redis_instance" "schoolsoft" {
  name               = "schoolsoft"
  tier               = var.redis_tier
  memory_size_gb     = var.redis_memory_gb
  redis_version      = "REDIS_7_2"
  authorized_network = google_compute_network.schoolsoft.id
  connect_mode       = "DIRECT_PEERING"
  auth_enabled       = true
  depends_on         = [google_project_service.schoolsoft]
}

resource "google_artifact_registry_repository" "schoolsoft" {
  repository_id = "schoolsoft"
  location      = var.region
  format        = "DOCKER"
  depends_on    = [google_project_service.schoolsoft]
}

resource "google_service_account" "schoolsoft" {
  for_each   = toset(["runtime", "migrations", "deploy"])
  account_id = "schoolsoft-${each.key}"
  depends_on = [google_project_service.schoolsoft]
}

resource "google_project_iam_member" "cloudsql_client" {
  for_each = toset(["runtime", "migrations"])
  project  = var.project_id
  role     = "roles/cloudsql.client"
  member   = google_service_account.schoolsoft[each.key].member
}

resource "google_project_iam_member" "cloud_run_deployer" {
  project = var.project_id
  role    = "roles/run.admin"
  member  = google_service_account.schoolsoft["deploy"].member
}

resource "google_compute_subnetwork_iam_member" "run_network_user" {
  subnetwork = google_compute_subnetwork.run.name
  region     = var.region
  role       = "roles/compute.networkUser"
  member     = google_service_account.schoolsoft["deploy"].member
}

resource "google_artifact_registry_repository_iam_member" "image_writer" {
  repository = google_artifact_registry_repository.schoolsoft.name
  location   = var.region
  role       = "roles/artifactregistry.writer"
  member     = google_service_account.schoolsoft["deploy"].member
}

resource "google_service_account_iam_member" "deploy_can_attach" {
  for_each           = toset(["runtime", "migrations"])
  service_account_id = google_service_account.schoolsoft[each.key].name
  role               = "roles/iam.serviceAccountUser"
  member             = google_service_account.schoolsoft["deploy"].member
}

locals {
  secrets = {
    database-url           = "runtime"
    migration-database-url = "migrations"
    redis-url              = "runtime"
    auth-secret            = "runtime"
    gateway-key            = "runtime"
    resend-key             = "runtime"
    sentry-dsn             = "runtime"
  }
}

resource "google_secret_manager_secret" "schoolsoft" {
  for_each  = local.secrets
  secret_id = "schoolsoft-${each.key}"
  replication {
    auto {}
  }
  depends_on = [google_project_service.schoolsoft]
}

resource "google_secret_manager_secret_iam_member" "read_secret" {
  for_each  = local.secrets
  secret_id = google_secret_manager_secret.schoolsoft[each.key].id
  role      = "roles/secretmanager.secretAccessor"
  member    = google_service_account.schoolsoft[each.value].member
}

resource "google_iam_workload_identity_pool" "github" {
  workload_identity_pool_id = "schoolsoft-github"
  depends_on                = [google_project_service.schoolsoft]
}

resource "google_iam_workload_identity_pool_provider" "github" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "backend-main"
  attribute_mapping = {
    "google.subject"          = "assertion.sub"
    "attribute.repository_id" = "assertion.repository_id"
  }
  attribute_condition = "assertion.repository_owner_id == '${var.github_owner_id}' && assertion.repository_id == '${var.github_backend_repository_id}' && assertion.ref == 'refs/heads/main' && assertion.environment == 'production'"
  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

resource "google_service_account_iam_member" "github_deploy" {
  service_account_id = google_service_account.schoolsoft["deploy"].name
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/attribute.repository_id/${var.github_backend_repository_id}"
}
