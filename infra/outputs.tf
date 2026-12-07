output "github_backend_variables" {
  value = {
    GCP_PROJECT                    = var.project_id
    GCP_REGION                     = var.region
    GCP_WORKLOAD_IDENTITY_PROVIDER = google_iam_workload_identity_pool_provider.github.name
    GCP_DEPLOY_SERVICE_ACCOUNT     = google_service_account.schoolsoft["deploy"].email
    GCP_RUNTIME_SERVICE_ACCOUNT    = google_service_account.schoolsoft["runtime"].email
    GCP_MIGRATION_SERVICE_ACCOUNT  = google_service_account.schoolsoft["migrations"].email
    CLOUD_SQL_CONNECTION           = google_sql_database_instance.schoolsoft.connection_name
    CLOUD_RUN_NETWORK              = google_compute_network.schoolsoft.name
    CLOUD_RUN_SUBNET               = google_compute_subnetwork.run.name
  }
}

output "redis_host" {
  value = google_redis_instance.schoolsoft.host
}

output "redis_port" {
  value = google_redis_instance.schoolsoft.port
}
