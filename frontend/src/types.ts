export interface User {
  id: number;
  username: string;
  full_name: string;
  role: string;
}

export interface QuickReply {
  label: string;
  value: string;
  variant: 'default' | 'primary' | 'success' | 'danger';
}

export interface InputConfig {
  allow_text: boolean;
  input_type: 'text' | 'number' | 'none';
  placeholder: string;
}

export interface ChatMessage {
  id: number;
  sender: 'bot' | 'user';
  text: string;
  card_type?: 'status' | 'hazard' | 'mission_progress' | null;
  card_data?: Record<string, any> | null;
  quick_replies: QuickReply[];
  created_at: string;
}

export interface Telemetry {
  connected: boolean;
  state: string;
  battery: number;
  x: number;
  y: number;
  current_zone: string;
  active_mission_id: number | null;
  queued_count: number;
  e_stop_active: boolean;
  speed: number;
  last_heartbeat_age_sec: number | null;
}

export interface Mission {
  id: number;
  section: string;
  box_name?: string;
  box_id: string;
  destination: string;
  status: string;
  failure_reason?: string | null;
  requested_by: string;
  created_at: string;
}

export interface Hazard {
  id: number;
  title: string;
  location: string;
  image_url: string;
  status: 'NEW' | 'RESOLVED';
  created_at: string;
  resolved_at?: string | null;
}

export interface WarehouseMarker {
  id: number;
  code: string;
  category: 'SECTION' | 'LINE' | 'BOX';
  label: string;
  x: number;
  y: number;
}
