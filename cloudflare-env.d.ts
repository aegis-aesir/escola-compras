declare namespace Cloudflare {
  interface Env {
    SELECTED_REQUEST_ENABLED?: string;
    SELECTED_REQUEST_CONSENT_KEY?: string;
    SELECTED_REQUEST_TOKEN?: string;
    SELECTED_REQUEST_CONFIRM_KEY?: string;
    SELECTED_REQUEST_SUBJECT?: string;
    SELECTED_REQUEST_PHONE?: string;
    SELECTED_REQUEST_DEPARTMENT?: string;
    DB?: D1Database;
    BUCKET?: R2Bucket;
    INTEGRATION_SECRET?: string;
    BRIDGE_MONITOR_SECRET?: string;
    WHATSAPP_SEND_ENABLED?: string;
  }
}
