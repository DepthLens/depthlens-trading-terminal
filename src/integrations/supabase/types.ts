export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      admin_emails: {
        Row: {
          email: string
        }
        ComputedFields: never
        Insert: {
          email: string
        }
        Update: {
          email?: string
        }
        Relationships: []
      }
      admin_logs: {
        Row: {
          action: string
          admin_email: string
          admin_id: string
          at: string
          id: number
          new_value: string | null
          old_value: string | null
          target_email: string | null
          target_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          admin_email: string
          admin_id: string
          at?: string
          id?: never
          new_value?: string | null
          old_value?: string | null
          target_email?: string | null
          target_id?: string | null
        }
        Update: {
          action?: string
          admin_email?: string
          admin_id?: string
          at?: string
          id?: never
          new_value?: string | null
          old_value?: string | null
          target_email?: string | null
          target_id?: string | null
        }
        Relationships: []
      }
      beta_codes: {
        Row: {
          active: boolean
          code: string
          created_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
        }
        Relationships: []
      }
      forex_api_calls: {
        Row: {
          at: string
          id: number
          pair: string | null
          purpose: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          id?: number
          pair?: string | null
          purpose: string
        }
        Update: {
          at?: string
          id?: number
          pair?: string | null
          purpose?: string
        }
        Relationships: []
      }
      forex_candles: {
        Row: {
          close: number
          high: number
          low: number
          open: number
          pair: string
          tf: string
          time: number
        }
        ComputedFields: never
        Insert: {
          close: number
          high: number
          low: number
          open: number
          pair: string
          tf: string
          time: number
        }
        Update: {
          close?: number
          high?: number
          low?: number
          open?: number
          pair?: string
          tf?: string
          time?: number
        }
        Relationships: []
      }
      forex_pair_sync: {
        Row: {
          created_at: string
          history_loaded: boolean
          last_fetch: string
          pair: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          history_loaded?: boolean
          last_fetch?: string
          pair: string
        }
        Update: {
          created_at?: string
          history_loaded?: boolean
          last_fetch?: string
          pair?: string
        }
        Relationships: []
      }
      forex_sync_state: {
        Row: {
          id: number
          last_run: string
        }
        ComputedFields: never
        Insert: {
          id?: number
          last_run?: string
        }
        Update: {
          id?: number
          last_run?: string
        }
        Relationships: []
      }
      memberships: {
        Row: {
          activated_by: string | null
          ends_at: string | null
          note: string | null
          plan: string
          starts_at: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          activated_by?: string | null
          ends_at?: string | null
          note?: string | null
          plan?: string
          starts_at?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          activated_by?: string | null
          ends_at?: string | null
          note?: string | null
          plan?: string
          starts_at?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "memberships_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ob_recorder_requests: {
        Row: {
          created_at: string
          request_id: number
          source: string
          ts: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          request_id: number
          source: string
          ts: string
        }
        Update: {
          created_at?: string
          request_id?: number
          source?: string
          ts?: string
        }
        Relationships: []
      }
      ob_recorder_state: {
        Row: {
          binance_blocked_until: string | null
          id: number
          last_agg_trade_id: number | null
          last_error: string | null
          oldest_removed_day: string | null
          recording_started_at: string
          retention_warning: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          binance_blocked_until?: string | null
          id?: number
          last_agg_trade_id?: number | null
          last_error?: string | null
          oldest_removed_day?: string | null
          recording_started_at?: string
          retention_warning?: string | null
          updated_at?: string
        }
        Update: {
          binance_blocked_until?: string | null
          id?: number
          last_agg_trade_id?: number | null
          last_error?: string | null
          oldest_removed_day?: string | null
          recording_started_at?: string
          retention_warning?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      ob_snapshots: {
        Row: {
          asks: number[]
          base: number
          bids: number[]
          close: number | null
          created_at: string
          high: number | null
          id: number
          low: number | null
          mid: number
          price_points: NonNullable<Json>
          source: string
          step: number
          symbol: string
          trade_levels: NonNullable<Json>
          ts: string
        }
        ComputedFields: never
        Insert: {
          asks: number[]
          base: number
          bids: number[]
          close?: number | null
          created_at?: string
          high?: number | null
          id?: never
          low?: number | null
          mid: number
          price_points?: NonNullable<Json>
          source: string
          step: number
          symbol?: string
          trade_levels?: NonNullable<Json>
          ts: string
        }
        Update: {
          asks?: number[]
          base?: number
          bids?: number[]
          close?: number | null
          created_at?: string
          high?: number | null
          id?: never
          low?: number | null
          mid?: number
          price_points?: NonNullable<Json>
          source?: string
          step?: number
          symbol?: string
          trade_levels?: NonNullable<Json>
          ts?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          beta_access: boolean
          created_at: string
          display_name: string | null
          email: string
          id: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          beta_access?: boolean
          created_at?: string
          display_name?: string | null
          email: string
          id: string
        }
        Update: {
          avatar_url?: string | null
          beta_access?: boolean
          created_at?: string
          display_name?: string | null
          email?: string
          id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_list_members: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          display_name: string
          email: string
          ends_at: string
          id: string
          is_admin: boolean
          last_sign_in: string
          note: string
          plan: string
          starts_at: string
          status: string
          verified: boolean
        }[]
      }
      admin_membership_action: {
        Args: {
          _action: string
          _days?: number
          _ends_at?: string
          _note?: string
          _plan?: string
          _user: string
        }
        Returns: undefined
      }
      expire_memberships: { Args: Record<PropertyKey, never>; Returns: number }
      fx_take_call: {
        Args: {
          _day_cap?: number
          _min_cap?: number
          _pair: string
          _purpose: string
        }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      ob_cvd: { Args: { p_from: string; p_to: string }; Returns: Json }
      ob_fire: { Args: { p_source: string; p_ts: string }; Returns: undefined }
      ob_footprint: {
        Args: { p_bin: number; p_from: string; p_to: string }
        Returns: Json
      }
      ob_history: {
        Args: { p_every: number; p_from: string; p_to: string }
        Returns: {
          asks: number[]
          base: number
          bids: number[]
          close: number
          high: number
          low: number
          mid: number
          price_points: Json
          source: string
          step: number
          trade_levels: Json
          ts: string
        }[]
      }
      ob_recorder_cleanup: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      ob_recorder_cleanup_budget: {
        Args: { p_budget: number }
        Returns: undefined
      }
      ob_recorder_status: { Args: Record<PropertyKey, never>; Returns: Json }
      ob_recorder_tick: { Args: Record<PropertyKey, never>; Returns: undefined }
      ob_retention_stats: { Args: Record<PropertyKey, never>; Returns: Json }
      ob_snapshots_bytes: { Args: Record<PropertyKey, never>; Returns: number }
      ob_store: {
        Args: { p_asks: Json; p_bids: Json; p_source: string; p_ts: string }
        Returns: undefined
      }
      ob_store_trades: { Args: { p_trades: Json }; Returns: undefined }
      ob_trade_profile: {
        Args: { p_bin: number; p_from: string; p_to: string }
        Returns: Json
      }
      redeem_beta_code: { Args: { _code: string }; Returns: boolean }
    }
    Enums: {
      app_role: "admin" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user"],
    },
  },
} as const
