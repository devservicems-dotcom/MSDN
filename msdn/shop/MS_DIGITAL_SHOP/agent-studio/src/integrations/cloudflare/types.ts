export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // internal generated database typing
  __InternalDatabase: {
    QuerySchemaVersion: "17.2";
  };
  public: {
    Tables: {
      agent_connectors: {
        Row: {
          agent_id: string;
          connector_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          agent_id: string;
          connector_id: string;
          user_id?: string;
        };
        Update: {
          agent_id?: string;
          connector_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "agent_connectors_agent_id_fkey";
            columns: ["agent_id"];
            isOneToOne: false;
            referencedRelation: "agents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "agent_connectors_connector_id_fkey";
            columns: ["connector_id"];
            isOneToOne: false;
            referencedRelation: "connectors";
            referencedColumns: ["id"];
          },
        ];
      };
      agent_skills: {
        Row: {
          agent_id: string;
          skill_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          agent_id: string;
          skill_id: string;
          user_id?: string;
        };
        Update: {
          agent_id?: string;
          skill_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "agent_skills_agent_id_fkey";
            columns: ["agent_id"];
            isOneToOne: false;
            referencedRelation: "agents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "agent_skills_skill_id_fkey";
            columns: ["skill_id"];
            isOneToOne: false;
            referencedRelation: "skills";
            referencedColumns: ["id"];
          },
        ];
      };
      agents: {
        Row: {
          archived: boolean;
          avatar: string;
          cost_limit_usd: number;
          created_at: string;
          description: string;
          fallback_model_ids: string[];
          id: string;
          instructions: string;
          language: string;
          memory: string;
          memory_enabled: boolean;
          name: string;
          permissions: NonNullable<Json>;
          primary_model_id: string | null;
          project_id: string | null;
          role: string;
          routing_strategy: string;
          runner_id: string | null;
          style: string;
          tools: string[];
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          archived?: boolean;
          avatar?: string;
          cost_limit_usd?: number;
          created_at?: string;
          description?: string;
          fallback_model_ids?: string[];
          id?: string;
          instructions?: string;
          language?: string;
          memory?: string;
          memory_enabled?: boolean;
          name: string;
          permissions?: NonNullable<Json>;
          primary_model_id?: string | null;
          project_id?: string | null;
          role?: string;
          routing_strategy?: string;
          runner_id?: string | null;
          style?: string;
          tools?: string[];
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          archived?: boolean;
          avatar?: string;
          cost_limit_usd?: number;
          created_at?: string;
          description?: string;
          fallback_model_ids?: string[];
          id?: string;
          instructions?: string;
          language?: string;
          memory?: string;
          memory_enabled?: boolean;
          name?: string;
          permissions?: NonNullable<Json>;
          primary_model_id?: string | null;
          project_id?: string | null;
          role?: string;
          routing_strategy?: string;
          runner_id?: string | null;
          style?: string;
          tools?: string[];
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "agents_primary_model_id_fkey";
            columns: ["primary_model_id"];
            isOneToOne: false;
            referencedRelation: "provider_models";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "agents_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "agents_runner_id_fkey";
            columns: ["runner_id"];
            isOneToOne: false;
            referencedRelation: "runners";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_logs: {
        Row: {
          action: string;
          created_at: string;
          id: string;
          meta: Json | null;
          target: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          created_at?: string;
          id?: string;
          meta?: Json | null;
          target?: string | null;
          user_id?: string;
        };
        Update: {
          action?: string;
          created_at?: string;
          id?: string;
          meta?: Json | null;
          target?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      connector_actions: {
        Row: {
          connector_id: string;
          description: string;
          enabled: boolean;
          error_note: string;
          id: string;
          method: string;
          name: string;
          output_note: string;
          params_schema: NonNullable<Json>;
          path: string;
          requires_confirmation: boolean;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          connector_id: string;
          description?: string;
          enabled?: boolean;
          error_note?: string;
          id?: string;
          method?: string;
          name: string;
          output_note?: string;
          params_schema?: NonNullable<Json>;
          path?: string;
          requires_confirmation?: boolean;
          user_id?: string;
        };
        Update: {
          connector_id?: string;
          description?: string;
          enabled?: boolean;
          error_note?: string;
          id?: string;
          method?: string;
          name?: string;
          output_note?: string;
          params_schema?: NonNullable<Json>;
          path?: string;
          requires_confirmation?: boolean;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "connector_actions_connector_id_fkey";
            columns: ["connector_id"];
            isOneToOne: false;
            referencedRelation: "connectors";
            referencedColumns: ["id"];
          },
        ];
      };
      connectors: {
        Row: {
          allowed_domains: string[];
          auth_config: NonNullable<Json>;
          auth_type: string;
          base_url: string;
          created_at: string;
          description: string;
          enabled: boolean;
          icon: string;
          id: string;
          installed_from: string | null;
          is_shared: boolean;
          key_hint: string | null;
          last_error: string | null;
          last_test_at: string | null;
          last_test_status: string | null;
          limits: NonNullable<Json>;
          name: string;
          type: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          allowed_domains?: string[];
          auth_config?: NonNullable<Json>;
          auth_type?: string;
          base_url?: string;
          created_at?: string;
          description?: string;
          enabled?: boolean;
          icon?: string;
          id?: string;
          installed_from?: string | null;
          is_shared?: boolean;
          key_hint?: string | null;
          last_error?: string | null;
          last_test_at?: string | null;
          last_test_status?: string | null;
          limits?: NonNullable<Json>;
          name: string;
          type?: string;
          user_id?: string;
        };
        Update: {
          allowed_domains?: string[];
          auth_config?: NonNullable<Json>;
          auth_type?: string;
          base_url?: string;
          created_at?: string;
          description?: string;
          enabled?: boolean;
          icon?: string;
          id?: string;
          installed_from?: string | null;
          is_shared?: boolean;
          key_hint?: string | null;
          last_error?: string | null;
          last_test_at?: string | null;
          last_test_status?: string | null;
          limits?: NonNullable<Json>;
          name?: string;
          type?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      conversations: {
        Row: {
          agent_id: string;
          created_at: string;
          id: string;
          project_id: string | null;
          title: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          agent_id: string;
          created_at?: string;
          id?: string;
          project_id?: string | null;
          title?: string;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          agent_id?: string;
          created_at?: string;
          id?: string;
          project_id?: string | null;
          title?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "conversations_agent_id_fkey";
            columns: ["agent_id"];
            isOneToOne: false;
            referencedRelation: "agents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "conversations_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      messages: {
        Row: {
          content: string;
          conversation_id: string;
          created_at: string;
          id: string;
          meta: NonNullable<Json>;
          role: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          content?: string;
          conversation_id: string;
          created_at?: string;
          id?: string;
          meta?: NonNullable<Json>;
          role: string;
          user_id?: string;
        };
        Update: {
          content?: string;
          conversation_id?: string;
          created_at?: string;
          id?: string;
          meta?: NonNullable<Json>;
          role?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey";
            columns: ["conversation_id"];
            isOneToOne: false;
            referencedRelation: "conversations";
            referencedColumns: ["id"];
          },
        ];
      };
      msdn_links: {
        Row: {
          email: string | null;
          firebase_uid: string;
          linked_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          email?: string | null;
          firebase_uid: string;
          linked_at?: string;
          user_id: string;
        };
        Update: {
          email?: string | null;
          firebase_uid?: string;
          linked_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      plans: {
        Row: {
          id: string;
          limits: NonNullable<Json>;
          name: string;
          price_note: string;
          sort: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          id: string;
          limits?: NonNullable<Json>;
          name: string;
          price_note?: string;
          sort?: number;
          updated_at?: string;
        };
        Update: {
          id?: string;
          limits?: NonNullable<Json>;
          name?: string;
          price_note?: string;
          sort?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      platform_settings: {
        Row: {
          key: string;
          updated_at: string;
          value: NonNullable<Json>;
        };
        ComputedFields: never;
        Insert: {
          key: string;
          updated_at?: string;
          value?: NonNullable<Json>;
        };
        Update: {
          key?: string;
          updated_at?: string;
          value?: NonNullable<Json>;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          avatar_url: string | null;
          created_at: string;
          display_name: string | null;
          email: string | null;
          id: string;
        };
        ComputedFields: never;
        Insert: {
          avatar_url?: string | null;
          created_at?: string;
          display_name?: string | null;
          email?: string | null;
          id: string;
        };
        Update: {
          avatar_url?: string | null;
          created_at?: string;
          display_name?: string | null;
          email?: string | null;
          id?: string;
        };
        Relationships: [];
      };
      project_file_versions: {
        Row: {
          author: string;
          content: string | null;
          created_at: string;
          file_id: string;
          id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          author?: string;
          content?: string | null;
          created_at?: string;
          file_id: string;
          id?: string;
          user_id?: string;
        };
        Update: {
          author?: string;
          content?: string | null;
          created_at?: string;
          file_id?: string;
          id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "project_file_versions_file_id_fkey";
            columns: ["file_id"];
            isOneToOne: false;
            referencedRelation: "project_files";
            referencedColumns: ["id"];
          },
        ];
      };
      project_files: {
        Row: {
          content: string | null;
          id: string;
          meta: NonNullable<Json>;
          mime: string;
          path: string;
          project_id: string;
          size: number;
          storage_path: string | null;
          updated_at: string;
          updated_by: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          content?: string | null;
          id?: string;
          meta?: NonNullable<Json>;
          mime?: string;
          path: string;
          project_id: string;
          size?: number;
          storage_path?: string | null;
          updated_at?: string;
          updated_by?: string;
          user_id?: string;
        };
        Update: {
          content?: string | null;
          id?: string;
          meta?: NonNullable<Json>;
          mime?: string;
          path?: string;
          project_id?: string;
          size?: number;
          storage_path?: string | null;
          updated_at?: string;
          updated_by?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "project_files_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      projects: {
        Row: {
          created_at: string;
          description: string;
          id: string;
          name: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          description?: string;
          id?: string;
          name: string;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          description?: string;
          id?: string;
          name?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      provider_connections: {
        Row: {
          base_url: string | null;
          billing_mode: string;
          created_at: string;
          enabled: boolean;
          extra: NonNullable<Json>;
          id: string;
          is_default: boolean;
          key_hint: string | null;
          last_error: string | null;
          last_test_at: string | null;
          last_test_status: string | null;
          name: string;
          provider: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          base_url?: string | null;
          billing_mode?: string;
          created_at?: string;
          enabled?: boolean;
          extra?: NonNullable<Json>;
          id?: string;
          is_default?: boolean;
          key_hint?: string | null;
          last_error?: string | null;
          last_test_at?: string | null;
          last_test_status?: string | null;
          name: string;
          provider: string;
          user_id?: string;
        };
        Update: {
          base_url?: string | null;
          billing_mode?: string;
          created_at?: string;
          enabled?: boolean;
          extra?: NonNullable<Json>;
          id?: string;
          is_default?: boolean;
          key_hint?: string | null;
          last_error?: string | null;
          last_test_at?: string | null;
          last_test_status?: string | null;
          name?: string;
          provider?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      provider_models: {
        Row: {
          available: boolean;
          capabilities: string[];
          capabilities_source: string;
          connection_id: string;
          context_length: number | null;
          display_name: string | null;
          id: string;
          is_free: boolean | null;
          last_checked_at: string;
          last_error: string | null;
          max_output: number | null;
          model_id: string;
          pricing: Json | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          available?: boolean;
          capabilities?: string[];
          capabilities_source?: string;
          connection_id: string;
          context_length?: number | null;
          display_name?: string | null;
          id?: string;
          is_free?: boolean | null;
          last_checked_at?: string;
          last_error?: string | null;
          max_output?: number | null;
          model_id: string;
          pricing?: Json | null;
          user_id?: string;
        };
        Update: {
          available?: boolean;
          capabilities?: string[];
          capabilities_source?: string;
          connection_id?: string;
          context_length?: number | null;
          display_name?: string | null;
          id?: string;
          is_free?: boolean | null;
          last_checked_at?: string;
          last_error?: string | null;
          max_output?: number | null;
          model_id?: string;
          pricing?: Json | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "provider_models_connection_id_fkey";
            columns: ["connection_id"];
            isOneToOne: false;
            referencedRelation: "provider_connections";
            referencedColumns: ["id"];
          },
        ];
      };
      reports: {
        Row: {
          created_at: string;
          id: string;
          message: string;
          status: string;
          subject: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          message: string;
          status?: string;
          subject: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          message?: string;
          status?: string;
          subject?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      runners: {
        Row: {
          base_url: string;
          capabilities: NonNullable<Json>;
          created_at: string;
          enabled: boolean;
          id: string;
          key_hint: string | null;
          last_error: string | null;
          last_test_at: string | null;
          last_test_status: string | null;
          name: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          base_url: string;
          capabilities?: NonNullable<Json>;
          created_at?: string;
          enabled?: boolean;
          id?: string;
          key_hint?: string | null;
          last_error?: string | null;
          last_test_at?: string | null;
          last_test_status?: string | null;
          name: string;
          user_id?: string;
        };
        Update: {
          base_url?: string;
          capabilities?: NonNullable<Json>;
          created_at?: string;
          enabled?: boolean;
          id?: string;
          key_hint?: string | null;
          last_error?: string | null;
          last_test_at?: string | null;
          last_test_status?: string | null;
          name?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      secrets_vault: {
        Row: {
          ciphertext: string;
          id: string;
          kind: string;
          ref_id: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          ciphertext: string;
          id?: string;
          kind: string;
          ref_id: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          ciphertext?: string;
          id?: string;
          kind?: string;
          ref_id?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      skill_versions: {
        Row: {
          content: string;
          created_at: string;
          id: string;
          skill_id: string;
          user_id: string;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          content: string;
          created_at?: string;
          id?: string;
          skill_id: string;
          user_id?: string;
          version: number;
        };
        Update: {
          content?: string;
          created_at?: string;
          id?: string;
          skill_id?: string;
          user_id?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "skill_versions_skill_id_fkey";
            columns: ["skill_id"];
            isOneToOne: false;
            referencedRelation: "skills";
            referencedColumns: ["id"];
          },
        ];
      };
      skills: {
        Row: {
          content: string;
          created_at: string;
          description: string;
          enabled: boolean;
          id: string;
          is_builtin: boolean;
          name: string;
          required_tools: string[];
          slug: string;
          source: string;
          updated_at: string;
          user_id: string | null;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          content?: string;
          created_at?: string;
          description?: string;
          enabled?: boolean;
          id?: string;
          is_builtin?: boolean;
          name: string;
          required_tools?: string[];
          slug: string;
          source?: string;
          updated_at?: string;
          user_id?: string | null;
          version?: number;
        };
        Update: {
          content?: string;
          created_at?: string;
          description?: string;
          enabled?: boolean;
          id?: string;
          is_builtin?: boolean;
          name?: string;
          required_tools?: string[];
          slug?: string;
          source?: string;
          updated_at?: string;
          user_id?: string | null;
          version?: number;
        };
        Relationships: [];
      };
      subscriptions: {
        Row: {
          note: string | null;
          plan_id: string;
          status: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          note?: string | null;
          plan_id?: string;
          status?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          note?: string | null;
          plan_id?: string;
          status?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "subscriptions_plan_id_fkey";
            columns: ["plan_id"];
            isOneToOne: false;
            referencedRelation: "plans";
            referencedColumns: ["id"];
          },
        ];
      };
      task_logs: {
        Row: {
          created_at: string;
          data: Json | null;
          id: string;
          kind: string;
          level: string;
          message: string;
          task_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          data?: Json | null;
          id?: string;
          kind?: string;
          level?: string;
          message: string;
          task_id: string;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          data?: Json | null;
          id?: string;
          kind?: string;
          level?: string;
          message?: string;
          task_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "task_logs_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["id"];
          },
        ];
      };
      task_steps: {
        Row: {
          id: string;
          idx: number;
          status: string;
          task_id: string;
          title: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          idx?: number;
          status?: string;
          task_id: string;
          title: string;
          updated_at?: string;
          user_id?: string;
        };
        Update: {
          id?: string;
          idx?: number;
          status?: string;
          task_id?: string;
          title?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "task_steps_task_id_fkey";
            columns: ["task_id"];
            isOneToOne: false;
            referencedRelation: "tasks";
            referencedColumns: ["id"];
          },
        ];
      };
      tasks: {
        Row: {
          agent_id: string | null;
          conversation_id: string;
          error: string | null;
          finished_at: string | null;
          id: string;
          model_used: string | null;
          pending: Json | null;
          started_at: string;
          state: Json | null;
          status: string;
          title: string;
          usage: NonNullable<Json>;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          agent_id?: string | null;
          conversation_id: string;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          model_used?: string | null;
          pending?: Json | null;
          started_at?: string;
          state?: Json | null;
          status?: string;
          title?: string;
          usage?: NonNullable<Json>;
          user_id?: string;
        };
        Update: {
          agent_id?: string | null;
          conversation_id?: string;
          error?: string | null;
          finished_at?: string | null;
          id?: string;
          model_used?: string | null;
          pending?: Json | null;
          started_at?: string;
          state?: Json | null;
          status?: string;
          title?: string;
          usage?: NonNullable<Json>;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "tasks_agent_id_fkey";
            columns: ["agent_id"];
            isOneToOne: false;
            referencedRelation: "agents";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "tasks_conversation_id_fkey";
            columns: ["conversation_id"];
            isOneToOne: false;
            referencedRelation: "conversations";
            referencedColumns: ["id"];
          },
        ];
      };
      usage_events: {
        Row: {
          agent_id: string | null;
          completion_tokens: number;
          connection_id: string | null;
          created_at: string;
          est_cost_usd: number | null;
          id: string;
          model: string;
          prompt_tokens: number;
          task_id: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          agent_id?: string | null;
          completion_tokens?: number;
          connection_id?: string | null;
          created_at?: string;
          est_cost_usd?: number | null;
          id?: string;
          model: string;
          prompt_tokens?: number;
          task_id?: string | null;
          user_id?: string;
        };
        Update: {
          agent_id?: string | null;
          completion_tokens?: number;
          connection_id?: string | null;
          created_at?: string;
          est_cost_usd?: number | null;
          id?: string;
          model?: string;
          prompt_tokens?: number;
          task_id?: string | null;
          user_id?: string;
        };
        Relationships: [];
      };
      user_roles: {
        Row: {
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [];
      };
      user_settings: {
        Row: {
          free_only: boolean;
          provider_failover_enabled: boolean;
          language: string;
          reduce_motion: boolean;
          spend_cap_usd: number;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          free_only?: boolean;
          provider_failover_enabled?: boolean;
          language?: string;
          reduce_motion?: boolean;
          spend_cap_usd?: number;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          free_only?: boolean;
          provider_failover_enabled?: boolean;
          language?: string;
          reduce_motion?: boolean;
          spend_cap_usd?: number;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"];
          _user_id: string;
        };
        Returns: boolean;
      };
    };
    Enums: {
      app_role: "admin" | "user";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalDatabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "user"],
    },
  },
} as const;
