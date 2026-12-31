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
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      admon_agendas: {
        Row: {
          active: boolean
          capacity: number
          created_at: string
          duration_minutes: number
          id: string
          max_days_ahead: number
          meeting_link: string
          min_notice_hours: number
          off_dates: string[]
          slug: string
          timezone: string
          title: string
          updated_at: string
          updated_by: string | null
          weekly_hours: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          capacity?: number
          created_at?: string
          duration_minutes?: number
          id?: string
          max_days_ahead?: number
          meeting_link?: string
          min_notice_hours?: number
          off_dates?: string[]
          slug: string
          timezone?: string
          title: string
          updated_at?: string
          updated_by?: string | null
          weekly_hours?: NonNullable<Json>
        }
        Update: {
          active?: boolean
          capacity?: number
          created_at?: string
          duration_minutes?: number
          id?: string
          max_days_ahead?: number
          meeting_link?: string
          min_notice_hours?: number
          off_dates?: string[]
          slug?: string
          timezone?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
          weekly_hours?: NonNullable<Json>
        }
        Relationships: []
      }
      admon_booking_messages: {
        Row: {
          attempts: number
          booking_id: string
          channel: string
          created_at: string
          id: string
          kind: string
          provider_response: string | null
          scheduled_for: string
          sent_at: string | null
          sent_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          booking_id: string
          channel: string
          created_at?: string
          id?: string
          kind: string
          provider_response?: string | null
          scheduled_for: string
          sent_at?: string | null
          sent_by?: string | null
          status?: string
        }
        Update: {
          attempts?: number
          booking_id?: string
          channel?: string
          created_at?: string
          id?: string
          kind?: string
          provider_response?: string | null
          scheduled_for?: string
          sent_at?: string | null
          sent_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "admon_booking_messages_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "admon_bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      admon_bookings: {
        Row: {
          agenda_id: string
          created_at: string
          email: string
          ends_at: string
          full_name: string
          id: string
          lead_id: string | null
          phone: string
          starts_at: string
          status: string
          status_at: string | null
          status_by: string | null
        }
        ComputedFields: never
        Insert: {
          agenda_id: string
          created_at?: string
          email: string
          ends_at: string
          full_name: string
          id?: string
          lead_id?: string | null
          phone: string
          starts_at: string
          status?: string
          status_at?: string | null
          status_by?: string | null
        }
        Update: {
          agenda_id?: string
          created_at?: string
          email?: string
          ends_at?: string
          full_name?: string
          id?: string
          lead_id?: string | null
          phone?: string
          starts_at?: string
          status?: string
          status_at?: string | null
          status_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "admon_bookings_agenda_id_fkey"
            columns: ["agenda_id"]
            isOneToOne: false
            referencedRelation: "admon_agendas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "admon_bookings_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "admon_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      admon_candidates: {
        Row: {
          branch: string
          country: string
          created_at: string
          created_by: string | null
          cv_files: NonNullable<Json>
          cv_link: string
          dropout_at: string | null
          dropout_by: string | null
          dropout_note: string | null
          dropout_reason: string | null
          email: string
          full_name: string
          handle_seconds: number | null
          id: string
          operations: NonNullable<Json>
          operations_at: string | null
          operations_decision: string | null
          operations_interviewer: string | null
          operations_no_show_at: string | null
          operations_scheduled_at: string | null
          operations_zoom_link: string | null
          phone: string
          polygraph_at: string | null
          polygraph_by: string | null
          polygraph_status: string
          position: string
          reference_calls: NonNullable<Json>
          screening: NonNullable<Json>
          screening_at: string | null
          screening_by: string | null
          screening_decision: string | null
          source_lead_id: string | null
          stage: string
          technical: NonNullable<Json>
          technical_at: string | null
          technical_decision: string | null
          technical_interviewer: string | null
          technical_no_show_at: string | null
          technical_scheduled_at: string | null
          timer_active_user_id: string | null
          timer_ended_at: string | null
          timer_last_seen_at: string | null
          timer_owner_id: string | null
          timer_started_at: string | null
          training_comment: string
          training_status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          branch?: string
          country?: string
          created_at?: string
          created_by?: string | null
          cv_files?: NonNullable<Json>
          cv_link?: string
          dropout_at?: string | null
          dropout_by?: string | null
          dropout_note?: string | null
          dropout_reason?: string | null
          email?: string
          full_name: string
          handle_seconds?: number | null
          id?: string
          operations?: NonNullable<Json>
          operations_at?: string | null
          operations_decision?: string | null
          operations_interviewer?: string | null
          operations_no_show_at?: string | null
          operations_scheduled_at?: string | null
          operations_zoom_link?: string | null
          phone?: string
          polygraph_at?: string | null
          polygraph_by?: string | null
          polygraph_status?: string
          position?: string
          reference_calls?: NonNullable<Json>
          screening?: NonNullable<Json>
          screening_at?: string | null
          screening_by?: string | null
          screening_decision?: string | null
          source_lead_id?: string | null
          stage?: string
          technical?: NonNullable<Json>
          technical_at?: string | null
          technical_decision?: string | null
          technical_interviewer?: string | null
          technical_no_show_at?: string | null
          technical_scheduled_at?: string | null
          timer_active_user_id?: string | null
          timer_ended_at?: string | null
          timer_last_seen_at?: string | null
          timer_owner_id?: string | null
          timer_started_at?: string | null
          training_comment?: string
          training_status?: string
          updated_at?: string
        }
        Update: {
          branch?: string
          country?: string
          created_at?: string
          created_by?: string | null
          cv_files?: NonNullable<Json>
          cv_link?: string
          dropout_at?: string | null
          dropout_by?: string | null
          dropout_note?: string | null
          dropout_reason?: string | null
          email?: string
          full_name?: string
          handle_seconds?: number | null
          id?: string
          operations?: NonNullable<Json>
          operations_at?: string | null
          operations_decision?: string | null
          operations_interviewer?: string | null
          operations_no_show_at?: string | null
          operations_scheduled_at?: string | null
          operations_zoom_link?: string | null
          phone?: string
          polygraph_at?: string | null
          polygraph_by?: string | null
          polygraph_status?: string
          position?: string
          reference_calls?: NonNullable<Json>
          screening?: NonNullable<Json>
          screening_at?: string | null
          screening_by?: string | null
          screening_decision?: string | null
          source_lead_id?: string | null
          stage?: string
          technical?: NonNullable<Json>
          technical_at?: string | null
          technical_decision?: string | null
          technical_interviewer?: string | null
          technical_no_show_at?: string | null
          technical_scheduled_at?: string | null
          timer_active_user_id?: string | null
          timer_ended_at?: string | null
          timer_last_seen_at?: string | null
          timer_owner_id?: string | null
          timer_started_at?: string | null
          training_comment?: string
          training_status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "admon_candidates_source_lead_id_fkey"
            columns: ["source_lead_id"]
            isOneToOne: false
            referencedRelation: "admon_leads"
            referencedColumns: ["id"]
          },
        ]
      }
      admon_leads: {
        Row: {
          age: string
          branch: string
          candidate_id: string | null
          comments: string
          contact_status: string
          country: string
          cv_filter: string
          cv_link: string
          email: string
          experience: string
          experience_time: string
          full_name: string
          id: string
          imported_at: string
          phone: string
          position: string
          presentation_link: string
          source_key: string
          source_row: number
          submitted_at: string | null
          video_link: string
        }
        ComputedFields: never
        Insert: {
          age?: string
          branch?: string
          candidate_id?: string | null
          comments?: string
          contact_status?: string
          country?: string
          cv_filter?: string
          cv_link?: string
          email?: string
          experience?: string
          experience_time?: string
          full_name: string
          id?: string
          imported_at?: string
          phone?: string
          position?: string
          presentation_link?: string
          source_key: string
          source_row: number
          submitted_at?: string | null
          video_link?: string
        }
        Update: {
          age?: string
          branch?: string
          candidate_id?: string | null
          comments?: string
          contact_status?: string
          country?: string
          cv_filter?: string
          cv_link?: string
          email?: string
          experience?: string
          experience_time?: string
          full_name?: string
          id?: string
          imported_at?: string
          phone?: string
          position?: string
          presentation_link?: string
          source_key?: string
          source_row?: number
          submitted_at?: string | null
          video_link?: string
        }
        Relationships: [
          {
            foreignKeyName: "admon_leads_candidate_id_fkey"
            columns: ["candidate_id"]
            isOneToOne: false
            referencedRelation: "admon_candidates"
            referencedColumns: ["id"]
          },
        ]
      }
      admon_preparation_emails: {
        Row: {
          body: string
          candidate_id: string
          http_status: number | null
          requested_at: string
          requested_by: string
          status: string
          subject: string
          to_email: string
        }
        ComputedFields: never
        Insert: {
          body: string
          candidate_id: string
          http_status?: number | null
          requested_at?: string
          requested_by: string
          status?: string
          subject: string
          to_email: string
        }
        Update: {
          body?: string
          candidate_id?: string
          http_status?: number | null
          requested_at?: string
          requested_by?: string
          status?: string
          subject?: string
          to_email?: string
        }
        Relationships: [
          {
            foreignKeyName: "admon_preparation_emails_candidate_id_fkey"
            columns: ["candidate_id"]
            isOneToOne: true
            referencedRelation: "admon_candidates"
            referencedColumns: ["id"]
          },
        ]
      }
      admon_stage_emails: {
        Row: {
          body: string
          candidate_id: string
          dedupe_key: string
          http_status: number | null
          id: string
          kind: string
          requested_at: string
          requested_by: string
          send_after: string | null
          status: string
          subject: string
          to_email: string
        }
        ComputedFields: never
        Insert: {
          body: string
          candidate_id: string
          dedupe_key: string
          http_status?: number | null
          id?: string
          kind: string
          requested_at?: string
          requested_by: string
          send_after?: string | null
          status?: string
          subject: string
          to_email: string
        }
        Update: {
          body?: string
          candidate_id?: string
          dedupe_key?: string
          http_status?: number | null
          id?: string
          kind?: string
          requested_at?: string
          requested_by?: string
          send_after?: string | null
          status?: string
          subject?: string
          to_email?: string
        }
        Relationships: [
          {
            foreignKeyName: "admon_stage_emails_candidate_id_fkey"
            columns: ["candidate_id"]
            isOneToOne: false
            referencedRelation: "admon_candidates"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_evaluations: {
        Row: {
          application_id: string
          areas_to_review: Json | null
          cefr: string | null
          created_at: string
          error_message: string | null
          grammar_evidence: Json | null
          id: string
          overall_score: number | null
          scores: Json | null
          state: string
          strengths: Json | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          application_id: string
          areas_to_review?: Json | null
          cefr?: string | null
          created_at?: string
          error_message?: string | null
          grammar_evidence?: Json | null
          id?: string
          overall_score?: number | null
          scores?: Json | null
          state?: string
          strengths?: Json | null
          updated_at?: string
        }
        Update: {
          application_id?: string
          areas_to_review?: Json | null
          cefr?: string | null
          created_at?: string
          error_message?: string | null
          grammar_evidence?: Json | null
          id?: string
          overall_score?: number | null
          scores?: Json | null
          state?: string
          strengths?: Json | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_evaluations_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: true
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_evaluations_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: true
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
        ]
      }
      applications: {
        Row: {
          archive_reason: string | null
          archived_at: string | null
          archived_by: string | null
          assigned_manager_id: string | null
          callcenter_experience: boolean
          callcenter_experience_level: string
          city: string
          city_id: string | null
          city_other: string | null
          consent_at: string | null
          contact_consent: boolean
          country: string
          country_code: string | null
          created_at: string
          created_by: string | null
          eligibility_note: string | null
          eligibility_override: boolean | null
          eligibility_override_at: string | null
          eligibility_override_by: string | null
          email: string
          full_name: string
          id: string
          last_contact_at: string | null
          phone: string
          phone_country_code: string | null
          phone_e164: string | null
          recruitment_approved_at: string | null
          screening_attempts: number
          screening_technical_resets: number
          second_filter_rescheduled_at: string | null
          second_filter_rescheduled_set_at: string | null
          source: string
          status: string
          submit_token: string
          submitted_at: string | null
          taught_children: boolean | null
          teaching_experience: string
          updated_at: string
          waiting_list_details: Json | null
          withdrawn_at: string | null
          withdrawn_reason: string | null
          withdrawn_stage: string | null
        }
        ComputedFields: never
        Insert: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          assigned_manager_id?: string | null
          callcenter_experience?: boolean
          callcenter_experience_level?: string
          city: string
          city_id?: string | null
          city_other?: string | null
          consent_at?: string | null
          contact_consent?: boolean
          country: string
          country_code?: string | null
          created_at?: string
          created_by?: string | null
          eligibility_note?: string | null
          eligibility_override?: boolean | null
          eligibility_override_at?: string | null
          eligibility_override_by?: string | null
          email: string
          full_name: string
          id?: string
          last_contact_at?: string | null
          phone: string
          phone_country_code?: string | null
          phone_e164?: string | null
          recruitment_approved_at?: string | null
          screening_attempts?: number
          screening_technical_resets?: number
          second_filter_rescheduled_at?: string | null
          second_filter_rescheduled_set_at?: string | null
          source?: string
          status?: string
          submit_token?: string
          submitted_at?: string | null
          taught_children?: boolean | null
          teaching_experience: string
          updated_at?: string
          waiting_list_details?: Json | null
          withdrawn_at?: string | null
          withdrawn_reason?: string | null
          withdrawn_stage?: string | null
        }
        Update: {
          archive_reason?: string | null
          archived_at?: string | null
          archived_by?: string | null
          assigned_manager_id?: string | null
          callcenter_experience?: boolean
          callcenter_experience_level?: string
          city?: string
          city_id?: string | null
          city_other?: string | null
          consent_at?: string | null
          contact_consent?: boolean
          country?: string
          country_code?: string | null
          created_at?: string
          created_by?: string | null
          eligibility_note?: string | null
          eligibility_override?: boolean | null
          eligibility_override_at?: string | null
          eligibility_override_by?: string | null
          email?: string
          full_name?: string
          id?: string
          last_contact_at?: string | null
          phone?: string
          phone_country_code?: string | null
          phone_e164?: string | null
          recruitment_approved_at?: string | null
          screening_attempts?: number
          screening_technical_resets?: number
          second_filter_rescheduled_at?: string | null
          second_filter_rescheduled_set_at?: string | null
          source?: string
          status?: string
          submit_token?: string
          submitted_at?: string | null
          taught_children?: boolean | null
          teaching_experience?: string
          updated_at?: string
          waiting_list_details?: Json | null
          withdrawn_at?: string | null
          withdrawn_reason?: string | null
          withdrawn_stage?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "applications_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "cities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "applications_country_code_fkey"
            columns: ["country_code"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["code"]
          },
        ]
      }
      appointments: {
        Row: {
          application_id: string
          calendly_event_name: string | null
          calendly_event_uri: string | null
          calendly_host_name: string | null
          calendly_invitee_uri: string | null
          canceled_at: string | null
          candidate_timezone: string
          created_at: string
          ends_at: string
          id: string
          interviewer_id: string | null
          meeting_link: string
          notes: string | null
          reschedule_count: number
          stage: string
          starts_at: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          application_id: string
          calendly_event_name?: string | null
          calendly_event_uri?: string | null
          calendly_host_name?: string | null
          calendly_invitee_uri?: string | null
          canceled_at?: string | null
          candidate_timezone?: string
          created_at?: string
          ends_at: string
          id?: string
          interviewer_id?: string | null
          meeting_link?: string
          notes?: string | null
          reschedule_count?: number
          stage?: string
          starts_at: string
          status?: string
          updated_at?: string
        }
        Update: {
          application_id?: string
          calendly_event_name?: string | null
          calendly_event_uri?: string | null
          calendly_host_name?: string | null
          calendly_invitee_uri?: string | null
          canceled_at?: string | null
          candidate_timezone?: string
          created_at?: string
          ends_at?: string
          id?: string
          interviewer_id?: string | null
          meeting_link?: string
          notes?: string | null
          reschedule_count?: number
          stage?: string
          starts_at?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "appointments_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
          {
            foreignKeyName: "appointments_interviewer_id_fkey"
            columns: ["interviewer_id"]
            isOneToOne: false
            referencedRelation: "interviewers"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          actor_role: string | null
          application_id: string | null
          created_at: string
          details: NonNullable<Json>
          entity_id: string | null
          entity_type: string
          id: string
          new_value: Json | null
          old_value: Json | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          actor_role?: string | null
          application_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          entity_id?: string | null
          entity_type: string
          id?: string
          new_value?: Json | null
          old_value?: Json | null
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          actor_role?: string | null
          application_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          entity_id?: string | null
          entity_type?: string
          id?: string
          new_value?: Json | null
          old_value?: Json | null
        }
        Relationships: []
      }
      blocked_dates: {
        Row: {
          blocked_on: string
          created_at: string
          id: string
          interviewer_id: string | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          blocked_on: string
          created_at?: string
          id?: string
          interviewer_id?: string | null
          reason?: string
        }
        Update: {
          blocked_on?: string
          created_at?: string
          id?: string
          interviewer_id?: string | null
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "blocked_dates_interviewer_id_fkey"
            columns: ["interviewer_id"]
            isOneToOne: false
            referencedRelation: "interviewers"
            referencedColumns: ["id"]
          },
        ]
      }
      bonus_installment_reports: {
        Row: {
          application_id: string
          bonus_key: string
          created_at: string
          installment: number
          paid_at: string | null
          reported_at: string | null
          state: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          application_id: string
          bonus_key: string
          created_at?: string
          installment: number
          paid_at?: string | null
          reported_at?: string | null
          state: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          application_id?: string
          bonus_key?: string
          created_at?: string
          installment?: number
          paid_at?: string | null
          reported_at?: string | null
          state?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bonus_installment_reports_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bonus_installment_reports_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
        ]
      }
      bonus_removals: {
        Row: {
          application_id: string
          bonus_key: string
          reason: string
          removed_at: string
          removed_by: string | null
        }
        ComputedFields: never
        Insert: {
          application_id: string
          bonus_key: string
          reason?: string
          removed_at?: string
          removed_by?: string | null
        }
        Update: {
          application_id?: string
          bonus_key?: string
          reason?: string
          removed_at?: string
          removed_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bonus_removals_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bonus_removals_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
        ]
      }
      candidate_action_tokens: {
        Row: {
          application_id: string
          created_at: string
          expires_at: string
          id: string
          purpose: string
          token_hash: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          application_id: string
          created_at?: string
          expires_at: string
          id?: string
          purpose: string
          token_hash: string
          used_at?: string | null
        }
        Update: {
          application_id?: string
          created_at?: string
          expires_at?: string
          id?: string
          purpose?: string
          token_hash?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "candidate_action_tokens_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_action_tokens_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
        ]
      }
      candidate_agreements: {
        Row: {
          application_id: string
          created_at: string
          created_by: string | null
          data: NonNullable<Json>
          document_status: string
          email_status: string
          error_message: string | null
          generated_at: string | null
          id: string
          is_test: boolean
          kind: string
          manager_evaluation_id: string | null
          sent_at: string | null
          signed: boolean
          storage_path: string | null
          template_file: string
          template_version: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          application_id: string
          created_at?: string
          created_by?: string | null
          data?: NonNullable<Json>
          document_status?: string
          email_status?: string
          error_message?: string | null
          generated_at?: string | null
          id?: string
          is_test?: boolean
          kind: string
          manager_evaluation_id?: string | null
          sent_at?: string | null
          signed?: boolean
          storage_path?: string | null
          template_file: string
          template_version: string
          updated_at?: string
        }
        Update: {
          application_id?: string
          created_at?: string
          created_by?: string | null
          data?: NonNullable<Json>
          document_status?: string
          email_status?: string
          error_message?: string | null
          generated_at?: string | null
          id?: string
          is_test?: boolean
          kind?: string
          manager_evaluation_id?: string | null
          sent_at?: string | null
          signed?: boolean
          storage_path?: string | null
          template_file?: string
          template_version?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "candidate_agreements_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_agreements_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
        ]
      }
      candidate_emails: {
        Row: {
          application_id: string
          body: string
          created_at: string
          error_message: string | null
          evaluation_id: string | null
          http_status: number | null
          id: string
          kind: string
          manager_evaluation_id: string | null
          response_message: string | null
          sent_by: string | null
          status: string
          subject: string
          to_email: string
        }
        ComputedFields: never
        Insert: {
          application_id: string
          body: string
          created_at?: string
          error_message?: string | null
          evaluation_id?: string | null
          http_status?: number | null
          id?: string
          kind: string
          manager_evaluation_id?: string | null
          response_message?: string | null
          sent_by?: string | null
          status?: string
          subject: string
          to_email: string
        }
        Update: {
          application_id?: string
          body?: string
          created_at?: string
          error_message?: string | null
          evaluation_id?: string | null
          http_status?: number | null
          id?: string
          kind?: string
          manager_evaluation_id?: string | null
          response_message?: string | null
          sent_by?: string | null
          status?: string
          subject?: string
          to_email?: string
        }
        Relationships: [
          {
            foreignKeyName: "candidate_emails_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_emails_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
          {
            foreignKeyName: "candidate_emails_evaluation_id_fkey"
            columns: ["evaluation_id"]
            isOneToOne: false
            referencedRelation: "interview_evaluations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "candidate_emails_manager_evaluation_id_fkey"
            columns: ["manager_evaluation_id"]
            isOneToOne: false
            referencedRelation: "manager_evaluations"
            referencedColumns: ["id"]
          },
        ]
      }
      cities: {
        Row: {
          active: boolean
          country_code: string
          created_at: string
          id: string
          name: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          country_code: string
          created_at?: string
          id?: string
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          country_code?: string
          created_at?: string
          id?: string
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cities_country_code_fkey"
            columns: ["country_code"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["code"]
          },
        ]
      }
      countries: {
        Row: {
          active: boolean
          code: string
          created_at: string
          dial_code: string
          flag: string
          name: string
          sort_order: number
          timezone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          dial_code: string
          flag?: string
          name: string
          sort_order?: number
          timezone?: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          dial_code?: string
          flag?: string
          name?: string
          sort_order?: number
          timezone?: string
          updated_at?: string
        }
        Relationships: []
      }
      evaluation_audit: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          created_at: string
          details: NonNullable<Json>
          evaluation_id: string
          id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          evaluation_id: string
          id?: string
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          evaluation_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "evaluation_audit_evaluation_id_fkey"
            columns: ["evaluation_id"]
            isOneToOne: false
            referencedRelation: "interview_evaluations"
            referencedColumns: ["id"]
          },
        ]
      }
      evaluation_jobs: {
        Row: {
          accomplishment: string
          biggest_mistake: string
          company: string
          created_at: string
          end_date: string
          evaluation_id: string
          gap_explanation: string
          hired_to_do: string
          id: string
          position: string
          rating_reason: string
          reason_for_leaving: string
          reference_comment: string
          slot: number
          start_date: string
          supervisor_contact: string
          supervisor_name: string
          supervisor_rating: number | null
        }
        ComputedFields: never
        Insert: {
          accomplishment?: string
          biggest_mistake?: string
          company?: string
          created_at?: string
          end_date?: string
          evaluation_id: string
          gap_explanation?: string
          hired_to_do?: string
          id?: string
          position?: string
          rating_reason?: string
          reason_for_leaving?: string
          reference_comment?: string
          slot?: number
          start_date?: string
          supervisor_contact?: string
          supervisor_name?: string
          supervisor_rating?: number | null
        }
        Update: {
          accomplishment?: string
          biggest_mistake?: string
          company?: string
          created_at?: string
          end_date?: string
          evaluation_id?: string
          gap_explanation?: string
          hired_to_do?: string
          id?: string
          position?: string
          rating_reason?: string
          reason_for_leaving?: string
          reference_comment?: string
          slot?: number
          start_date?: string
          supervisor_contact?: string
          supervisor_name?: string
          supervisor_rating?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "evaluation_jobs_evaluation_id_fkey"
            columns: ["evaluation_id"]
            isOneToOne: false
            referencedRelation: "interview_evaluations"
            referencedColumns: ["id"]
          },
        ]
      }
      evaluation_verbs: {
        Row: {
          correct: boolean
          created_at: string
          evaluation_id: string
          id: string
          position: number
          verb: string
        }
        ComputedFields: never
        Insert: {
          correct?: boolean
          created_at?: string
          evaluation_id: string
          id?: string
          position?: number
          verb: string
        }
        Update: {
          correct?: boolean
          created_at?: string
          evaluation_id?: string
          id?: string
          position?: number
          verb?: string
        }
        Relationships: [
          {
            foreignKeyName: "evaluation_verbs_evaluation_id_fkey"
            columns: ["evaluation_id"]
            isOneToOne: false
            referencedRelation: "interview_evaluations"
            referencedColumns: ["id"]
          },
        ]
      }
      interview_evaluations: {
        Row: {
          application_id: string
          appointment_id: string | null
          attempt_number: number
          category_scores: NonNullable<Json>
          comments: string | null
          compliance_score: number | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_reason: string | null
          decision_stage: string | null
          evaluator_id: string
          final_result: string | null
          handle_seconds: number | null
          hiring_bonus: string | null
          id: string
          interview_date: string | null
          is_test: boolean
          last_edited_by: string | null
          last_roleplay_date: string | null
          live_cefr: string | null
          not_approved_other: string | null
          not_approved_reasons: NonNullable<Json>
          profile_tier: string | null
          profile_tier_at: string | null
          profile_tier_by: string | null
          profile_tier_reason: string | null
          red_flags: string | null
          reopened_at: string | null
          retake_date: string | null
          retake_reason: string | null
          retake_time: string | null
          sections: NonNullable<Json>
          start_section: string | null
          started_at: string
          status: string
          submitted_at: string | null
          timer_active_user_id: string | null
          timer_ended_at: string | null
          timer_last_seen_at: string | null
          timer_owner_id: string | null
          timer_started_at: string | null
          total_score: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          application_id: string
          appointment_id?: string | null
          attempt_number?: number
          category_scores?: NonNullable<Json>
          comments?: string | null
          compliance_score?: number | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_reason?: string | null
          decision_stage?: string | null
          evaluator_id: string
          final_result?: string | null
          handle_seconds?: number | null
          hiring_bonus?: string | null
          id?: string
          interview_date?: string | null
          is_test?: boolean
          last_edited_by?: string | null
          last_roleplay_date?: string | null
          live_cefr?: string | null
          not_approved_other?: string | null
          not_approved_reasons?: NonNullable<Json>
          profile_tier?: string | null
          profile_tier_at?: string | null
          profile_tier_by?: string | null
          profile_tier_reason?: string | null
          red_flags?: string | null
          reopened_at?: string | null
          retake_date?: string | null
          retake_reason?: string | null
          retake_time?: string | null
          sections?: NonNullable<Json>
          start_section?: string | null
          started_at?: string
          status?: string
          submitted_at?: string | null
          timer_active_user_id?: string | null
          timer_ended_at?: string | null
          timer_last_seen_at?: string | null
          timer_owner_id?: string | null
          timer_started_at?: string | null
          total_score?: number | null
          updated_at?: string
        }
        Update: {
          application_id?: string
          appointment_id?: string | null
          attempt_number?: number
          category_scores?: NonNullable<Json>
          comments?: string | null
          compliance_score?: number | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_reason?: string | null
          decision_stage?: string | null
          evaluator_id?: string
          final_result?: string | null
          handle_seconds?: number | null
          hiring_bonus?: string | null
          id?: string
          interview_date?: string | null
          is_test?: boolean
          last_edited_by?: string | null
          last_roleplay_date?: string | null
          live_cefr?: string | null
          not_approved_other?: string | null
          not_approved_reasons?: NonNullable<Json>
          profile_tier?: string | null
          profile_tier_at?: string | null
          profile_tier_by?: string | null
          profile_tier_reason?: string | null
          red_flags?: string | null
          reopened_at?: string | null
          retake_date?: string | null
          retake_reason?: string | null
          retake_time?: string | null
          sections?: NonNullable<Json>
          start_section?: string | null
          started_at?: string
          status?: string
          submitted_at?: string | null
          timer_active_user_id?: string | null
          timer_ended_at?: string | null
          timer_last_seen_at?: string | null
          timer_owner_id?: string | null
          timer_started_at?: string | null
          total_score?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "interview_evaluations_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "interview_evaluations_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
          {
            foreignKeyName: "interview_evaluations_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "appointments"
            referencedColumns: ["id"]
          },
        ]
      }
      interview_settings: {
        Row: {
          allow_reapply_days: number
          assignment_mode: string
          booking_opens_on: string | null
          buffer_minutes: number
          calendly_last_attempt_at: string | null
          calendly_last_sync_error: string | null
          calendly_last_sync_result: Json | null
          calendly_last_synced_at: string | null
          created_at: string
          default_meeting_link: string
          duration_minutes: number
          id: boolean
          manager_calendly_url: string
          max_booking_days: number
          max_per_slot: number
          min_notice_hours: number
          minimum_download_mbps: number
          minimum_upload_mbps: number
          native_booking_enabled: boolean
          reminder_offsets_minutes: number[]
          templates: NonNullable<Json>
          timezone: string
          token_expiry_days: number
          updated_at: string
          weekly_hours: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          allow_reapply_days?: number
          assignment_mode?: string
          booking_opens_on?: string | null
          buffer_minutes?: number
          calendly_last_attempt_at?: string | null
          calendly_last_sync_error?: string | null
          calendly_last_sync_result?: Json | null
          calendly_last_synced_at?: string | null
          created_at?: string
          default_meeting_link?: string
          duration_minutes?: number
          id?: boolean
          manager_calendly_url?: string
          max_booking_days?: number
          max_per_slot?: number
          min_notice_hours?: number
          minimum_download_mbps?: number
          minimum_upload_mbps?: number
          native_booking_enabled?: boolean
          reminder_offsets_minutes?: number[]
          templates?: NonNullable<Json>
          timezone?: string
          token_expiry_days?: number
          updated_at?: string
          weekly_hours?: NonNullable<Json>
        }
        Update: {
          allow_reapply_days?: number
          assignment_mode?: string
          booking_opens_on?: string | null
          buffer_minutes?: number
          calendly_last_attempt_at?: string | null
          calendly_last_sync_error?: string | null
          calendly_last_sync_result?: Json | null
          calendly_last_synced_at?: string | null
          created_at?: string
          default_meeting_link?: string
          duration_minutes?: number
          id?: boolean
          manager_calendly_url?: string
          max_booking_days?: number
          max_per_slot?: number
          min_notice_hours?: number
          minimum_download_mbps?: number
          minimum_upload_mbps?: number
          native_booking_enabled?: boolean
          reminder_offsets_minutes?: number[]
          templates?: NonNullable<Json>
          timezone?: string
          token_expiry_days?: number
          updated_at?: string
          weekly_hours?: NonNullable<Json>
        }
        Relationships: []
      }
      interviewer_availability: {
        Row: {
          created_at: string
          end_time: string
          id: string
          interviewer_id: string
          start_time: string
          weekday: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          end_time: string
          id?: string
          interviewer_id: string
          start_time: string
          weekday: number
        }
        Update: {
          created_at?: string
          end_time?: string
          id?: string
          interviewer_id?: string
          start_time?: string
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "interviewer_availability_interviewer_id_fkey"
            columns: ["interviewer_id"]
            isOneToOne: false
            referencedRelation: "interviewers"
            referencedColumns: ["id"]
          },
        ]
      }
      interviewers: {
        Row: {
          active: boolean
          country_codes: string[]
          created_at: string
          email: string
          full_name: string
          id: string
          meeting_link: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          country_codes?: string[]
          created_at?: string
          email: string
          full_name: string
          id?: string
          meeting_link?: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          country_codes?: string[]
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          meeting_link?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      manager_evaluations: {
        Row: {
          application_id: string
          appointment_at: string | null
          attempt_number: number
          checks: NonNullable<Json>
          created_at: string
          critical_red_flag: boolean
          decided_at: string | null
          decided_by: string | null
          decision_reason: string | null
          decision_stage: string
          demo_topic: string | null
          eligible_again_date: string | null
          evaluator_id: string | null
          evidence: NonNullable<Json>
          final_decision: string | null
          gates: NonNullable<Json>
          handle_seconds: number | null
          id: string
          improvement_areas: string | null
          internal_comments: string | null
          manager_id: string | null
          no_show_marked_at: string | null
          profile_tier: string | null
          profile_tier_at: string | null
          profile_tier_by: string | null
          profile_tier_reason: string | null
          recommendation: string | null
          red_flags: string | null
          reopened_at: string | null
          scores: NonNullable<Json>
          started_at: string
          status: string
          submitted_at: string | null
          timer_active_user_id: string | null
          timer_ended_at: string | null
          timer_last_seen_at: string | null
          timer_owner_id: string | null
          timer_started_at: string | null
          total_score: number | null
          updated_at: string
          verifications: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          application_id: string
          appointment_at?: string | null
          attempt_number?: number
          checks?: NonNullable<Json>
          created_at?: string
          critical_red_flag?: boolean
          decided_at?: string | null
          decided_by?: string | null
          decision_reason?: string | null
          decision_stage?: string
          demo_topic?: string | null
          eligible_again_date?: string | null
          evaluator_id?: string | null
          evidence?: NonNullable<Json>
          final_decision?: string | null
          gates?: NonNullable<Json>
          handle_seconds?: number | null
          id?: string
          improvement_areas?: string | null
          internal_comments?: string | null
          manager_id?: string | null
          no_show_marked_at?: string | null
          profile_tier?: string | null
          profile_tier_at?: string | null
          profile_tier_by?: string | null
          profile_tier_reason?: string | null
          recommendation?: string | null
          red_flags?: string | null
          reopened_at?: string | null
          scores?: NonNullable<Json>
          started_at?: string
          status?: string
          submitted_at?: string | null
          timer_active_user_id?: string | null
          timer_ended_at?: string | null
          timer_last_seen_at?: string | null
          timer_owner_id?: string | null
          timer_started_at?: string | null
          total_score?: number | null
          updated_at?: string
          verifications?: NonNullable<Json>
        }
        Update: {
          application_id?: string
          appointment_at?: string | null
          attempt_number?: number
          checks?: NonNullable<Json>
          created_at?: string
          critical_red_flag?: boolean
          decided_at?: string | null
          decided_by?: string | null
          decision_reason?: string | null
          decision_stage?: string
          demo_topic?: string | null
          eligible_again_date?: string | null
          evaluator_id?: string | null
          evidence?: NonNullable<Json>
          final_decision?: string | null
          gates?: NonNullable<Json>
          handle_seconds?: number | null
          id?: string
          improvement_areas?: string | null
          internal_comments?: string | null
          manager_id?: string | null
          no_show_marked_at?: string | null
          profile_tier?: string | null
          profile_tier_at?: string | null
          profile_tier_by?: string | null
          profile_tier_reason?: string | null
          recommendation?: string | null
          red_flags?: string | null
          reopened_at?: string | null
          scores?: NonNullable<Json>
          started_at?: string
          status?: string
          submitted_at?: string | null
          timer_active_user_id?: string | null
          timer_ended_at?: string | null
          timer_last_seen_at?: string | null
          timer_owner_id?: string | null
          timer_started_at?: string | null
          total_score?: number | null
          updated_at?: string
          verifications?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "manager_evaluations_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "manager_evaluations_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
        ]
      }
      manager_requisitions: {
        Row: {
          area: string
          branch: string
          comments: string
          contract_type: string
          country_code: string
          created_at: string
          created_by: string | null
          currency: string
          deadline: string | null
          id: string
          lob_group: string
          location: string
          position: string | null
          priority: string
          reason: string
          salary: number | null
          shift: string
          spots: number
          status: string
          training_branch: string
          training_schedule: string
          updated_at: string
          work_schedule: string
        }
        ComputedFields: never
        Insert: {
          area?: string
          branch?: string
          comments?: string
          contract_type?: string
          country_code: string
          created_at?: string
          created_by?: string | null
          currency?: string
          deadline?: string | null
          id?: string
          lob_group?: string
          location?: string
          position?: string | null
          priority?: string
          reason?: string
          salary?: number | null
          shift?: string
          spots?: number
          status?: string
          training_branch?: string
          training_schedule?: string
          updated_at?: string
          work_schedule?: string
        }
        Update: {
          area?: string
          branch?: string
          comments?: string
          contract_type?: string
          country_code?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          deadline?: string | null
          id?: string
          lob_group?: string
          location?: string
          position?: string | null
          priority?: string
          reason?: string
          salary?: number | null
          shift?: string
          spots?: number
          status?: string
          training_branch?: string
          training_schedule?: string
          updated_at?: string
          work_schedule?: string
        }
        Relationships: []
      }
      native_booking_notifications: {
        Row: {
          appointment_id: string
          created_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          appointment_id: string
          created_at?: string
          status?: string
        }
        Update: {
          appointment_id?: string
          created_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "native_booking_notifications_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: true
            referencedRelation: "appointments"
            referencedColumns: ["id"]
          },
        ]
      }
      onboarding_emails: {
        Row: {
          attempts: number
          created_at: string
          dedupe_key: string
          detail: string
          id: string
          kind: string
          locked_until: string | null
          onboarding_id: string
          status: string
          to_email: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          dedupe_key: string
          detail?: string
          id?: string
          kind: string
          locked_until?: string | null
          onboarding_id: string
          status?: string
          to_email: string
        }
        Update: {
          attempts?: number
          created_at?: string
          dedupe_key?: string
          detail?: string
          id?: string
          kind?: string
          locked_until?: string | null
          onboarding_id?: string
          status?: string
          to_email?: string
        }
        Relationships: [
          {
            foreignKeyName: "onboarding_emails_onboarding_id_fkey"
            columns: ["onboarding_id"]
            isOneToOne: false
            referencedRelation: "onboarding_files"
            referencedColumns: ["id"]
          },
        ]
      }
      onboarding_files: {
        Row: {
          country: string
          created_at: string
          created_by: string | null
          data_reason: string
          data_status: string
          documents: NonNullable<Json>
          email: string
          id: string
          last_email_requested_at: string | null
          last_error: string | null
          last_synced_at: string | null
          nomi4_country_id: number | null
          nomi4_employee_id: number | null
          reference: string
          round: number
          scope: string
          status: string
          subject_id: string
          submitted_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          country?: string
          created_at?: string
          created_by?: string | null
          data_reason?: string
          data_status?: string
          documents?: NonNullable<Json>
          email?: string
          id?: string
          last_email_requested_at?: string | null
          last_error?: string | null
          last_synced_at?: string | null
          nomi4_country_id?: number | null
          nomi4_employee_id?: number | null
          reference: string
          round?: number
          scope: string
          status?: string
          subject_id: string
          submitted_at?: string | null
          updated_at?: string
        }
        Update: {
          country?: string
          created_at?: string
          created_by?: string | null
          data_reason?: string
          data_status?: string
          documents?: NonNullable<Json>
          email?: string
          id?: string
          last_email_requested_at?: string | null
          last_error?: string | null
          last_synced_at?: string | null
          nomi4_country_id?: number | null
          nomi4_employee_id?: number | null
          reference?: string
          round?: number
          scope?: string
          status?: string
          subject_id?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      onboarding_settings: {
        Row: {
          auto_send: boolean
          id: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          auto_send?: boolean
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          auto_send?: boolean
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      onboarding_tokens: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          onboarding_id: string
          revoked_at: string | null
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          onboarding_id: string
          revoked_at?: string | null
          token_hash: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          onboarding_id?: string
          revoked_at?: string | null
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "onboarding_tokens_onboarding_id_fkey"
            columns: ["onboarding_id"]
            isOneToOne: false
            referencedRelation: "onboarding_files"
            referencedColumns: ["id"]
          },
        ]
      }
      recruiter_agenda: {
        Row: {
          actual_count: number
          category: string
          connected_count: number
          created_at: string
          ends_at: string
          id: string
          notes: string
          source_key: string | null
          starts_at: string
          status: string
          target_count: number
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actual_count?: number
          category: string
          connected_count?: number
          created_at?: string
          ends_at: string
          id?: string
          notes?: string
          source_key?: string | null
          starts_at: string
          status?: string
          target_count?: number
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          actual_count?: number
          category?: string
          connected_count?: number
          created_at?: string
          ends_at?: string
          id?: string
          notes?: string
          source_key?: string | null
          starts_at?: string
          status?: string
          target_count?: number
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      recruiter_agenda_priorities: {
        Row: {
          agenda_date: string
          created_at: string
          done: boolean
          id: string
          slot: number
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agenda_date: string
          created_at?: string
          done?: boolean
          id?: string
          slot: number
          title?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          agenda_date?: string
          created_at?: string
          done?: boolean
          id?: string
          slot?: number
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      recruitment_leads: {
        Row: {
          age: string
          app_pending_fields: string[]
          branch: string
          call_at: string | null
          call_date: string
          call_recruiter: string
          call_time: string
          cc_exp: string
          cc_time: string
          comment: string
          created_at: string
          edited_by: string | null
          edited_in_app_at: string | null
          email: string
          email_norm: string
          filtro_lead: string
          full_name: string
          id: string
          imported_at: string
          interview_date: string
          interview_result: string
          lead_country: string
          lead_created_at: string | null
          llamada: string
          lob: string
          mensaje: string
          msg_at: string | null
          msg_date: string
          msg_recruiter: string
          msg_time: string
          phone: string
          source_row: number
          source_sheet: string
          teaching_exp: string
          teaching_time: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          age?: string
          app_pending_fields?: string[]
          branch?: string
          call_at?: string | null
          call_date?: string
          call_recruiter?: string
          call_time?: string
          cc_exp?: string
          cc_time?: string
          comment?: string
          created_at?: string
          edited_by?: string | null
          edited_in_app_at?: string | null
          email?: string
          email_norm?: string
          filtro_lead?: string
          full_name?: string
          id?: string
          imported_at?: string
          interview_date?: string
          interview_result?: string
          lead_country?: string
          lead_created_at?: string | null
          llamada?: string
          lob: string
          mensaje?: string
          msg_at?: string | null
          msg_date?: string
          msg_recruiter?: string
          msg_time?: string
          phone?: string
          source_row: number
          source_sheet: string
          teaching_exp?: string
          teaching_time?: string
          updated_at?: string
        }
        Update: {
          age?: string
          app_pending_fields?: string[]
          branch?: string
          call_at?: string | null
          call_date?: string
          call_recruiter?: string
          call_time?: string
          cc_exp?: string
          cc_time?: string
          comment?: string
          created_at?: string
          edited_by?: string | null
          edited_in_app_at?: string | null
          email?: string
          email_norm?: string
          filtro_lead?: string
          full_name?: string
          id?: string
          imported_at?: string
          interview_date?: string
          interview_result?: string
          lead_country?: string
          lead_created_at?: string | null
          llamada?: string
          lob?: string
          mensaje?: string
          msg_at?: string | null
          msg_date?: string
          msg_recruiter?: string
          msg_time?: string
          phone?: string
          source_row?: number
          source_sheet?: string
          teaching_exp?: string
          teaching_time?: string
          updated_at?: string
        }
        Relationships: []
      }
      recruitment_progress: {
        Row: {
          application_id: string
          created_at: string
          device_confirmed: boolean
          grammar_test_confirmed: boolean
          grammar_test_notes: string
          grammar_test_score: number | null
          grammar_test_status: string
          grammar_test_verified: boolean
          grammar_topics_confirmed: boolean
          internet_download_mbps: number | null
          internet_override: boolean
          internet_override_at: string | null
          internet_override_by: string | null
          internet_override_note: string | null
          internet_ping_ms: number | null
          internet_speed_mbps: number | null
          internet_test_passed: boolean
          internet_tested_at: string | null
          internet_upload_mbps: number | null
          jobs_count: number | null
          references_declaration: boolean
          resume_filename: string | null
          resume_path: string | null
          resume_replaced_at: string | null
          resume_uploaded_at: string | null
          sample_class_confirmed: boolean
          scheduling_status: string
          system_info_filename: string | null
          system_info_path: string | null
          system_info_uploaded_at: string | null
          updated_at: string
          work_modality: string | null
        }
        ComputedFields: never
        Insert: {
          application_id: string
          created_at?: string
          device_confirmed?: boolean
          grammar_test_confirmed?: boolean
          grammar_test_notes?: string
          grammar_test_score?: number | null
          grammar_test_status?: string
          grammar_test_verified?: boolean
          grammar_topics_confirmed?: boolean
          internet_download_mbps?: number | null
          internet_override?: boolean
          internet_override_at?: string | null
          internet_override_by?: string | null
          internet_override_note?: string | null
          internet_ping_ms?: number | null
          internet_speed_mbps?: number | null
          internet_test_passed?: boolean
          internet_tested_at?: string | null
          internet_upload_mbps?: number | null
          jobs_count?: number | null
          references_declaration?: boolean
          resume_filename?: string | null
          resume_path?: string | null
          resume_replaced_at?: string | null
          resume_uploaded_at?: string | null
          sample_class_confirmed?: boolean
          scheduling_status?: string
          system_info_filename?: string | null
          system_info_path?: string | null
          system_info_uploaded_at?: string | null
          updated_at?: string
          work_modality?: string | null
        }
        Update: {
          application_id?: string
          created_at?: string
          device_confirmed?: boolean
          grammar_test_confirmed?: boolean
          grammar_test_notes?: string
          grammar_test_score?: number | null
          grammar_test_status?: string
          grammar_test_verified?: boolean
          grammar_topics_confirmed?: boolean
          internet_download_mbps?: number | null
          internet_override?: boolean
          internet_override_at?: string | null
          internet_override_by?: string | null
          internet_override_note?: string | null
          internet_ping_ms?: number | null
          internet_speed_mbps?: number | null
          internet_test_passed?: boolean
          internet_tested_at?: string | null
          internet_upload_mbps?: number | null
          jobs_count?: number | null
          references_declaration?: boolean
          resume_filename?: string | null
          resume_path?: string | null
          resume_replaced_at?: string | null
          resume_uploaded_at?: string | null
          sample_class_confirmed?: boolean
          scheduling_status?: string
          system_info_filename?: string | null
          system_info_path?: string | null
          system_info_uploaded_at?: string | null
          updated_at?: string
          work_modality?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "recruitment_progress_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: true
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recruitment_progress_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: true
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
        ]
      }
      referral_access_codes: {
        Row: {
          attempts: number
          code_hash: string
          created_at: string
          email: string
          expires_at: string
          id: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          code_hash: string
          created_at?: string
          email: string
          expires_at: string
          id?: string
          used_at?: string | null
        }
        Update: {
          attempts?: number
          code_hash?: string
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          used_at?: string | null
        }
        Relationships: []
      }
      referral_sessions: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          referrer_id: string
          revoked_at: string | null
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          referrer_id: string
          revoked_at?: string | null
          token_hash: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          referrer_id?: string
          revoked_at?: string | null
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "referral_sessions_referrer_id_fkey"
            columns: ["referrer_id"]
            isOneToOne: false
            referencedRelation: "referrers"
            referencedColumns: ["id"]
          },
        ]
      }
      referrals: {
        Row: {
          agenda_invite_email: string | null
          agenda_invite_sent_at: string | null
          application_id: string | null
          bonus_status: string
          branch: string
          call_at: string | null
          call_by: string | null
          call_result: string
          comments: string
          confirmation_sent_at: string | null
          created_at: string
          created_by: string | null
          disputed: boolean
          id: string
          lob: string
          notified_at: string | null
          notified_stage: string | null
          raw: NonNullable<Json>
          referred_email: string | null
          referred_name: string
          referred_phone: string
          referrer_id: string | null
          source: string
          source_row: number | null
          source_sheet: string | null
          submitted_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agenda_invite_email?: string | null
          agenda_invite_sent_at?: string | null
          application_id?: string | null
          bonus_status?: string
          branch?: string
          call_at?: string | null
          call_by?: string | null
          call_result?: string
          comments?: string
          confirmation_sent_at?: string | null
          created_at?: string
          created_by?: string | null
          disputed?: boolean
          id?: string
          lob?: string
          notified_at?: string | null
          notified_stage?: string | null
          raw?: NonNullable<Json>
          referred_email?: string | null
          referred_name?: string
          referred_phone?: string
          referrer_id?: string | null
          source?: string
          source_row?: number | null
          source_sheet?: string | null
          submitted_at?: string | null
          updated_at?: string
        }
        Update: {
          agenda_invite_email?: string | null
          agenda_invite_sent_at?: string | null
          application_id?: string | null
          bonus_status?: string
          branch?: string
          call_at?: string | null
          call_by?: string | null
          call_result?: string
          comments?: string
          confirmation_sent_at?: string | null
          created_at?: string
          created_by?: string | null
          disputed?: boolean
          id?: string
          lob?: string
          notified_at?: string | null
          notified_stage?: string | null
          raw?: NonNullable<Json>
          referred_email?: string | null
          referred_name?: string
          referred_phone?: string
          referrer_id?: string | null
          source?: string
          source_row?: number | null
          source_sheet?: string | null
          submitted_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "referrals_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referrals_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
          {
            foreignKeyName: "referrals_referrer_id_fkey"
            columns: ["referrer_id"]
            isOneToOne: false
            referencedRelation: "referrers"
            referencedColumns: ["id"]
          },
        ]
      }
      referrers: {
        Row: {
          created_at: string
          email: string | null
          email_validated_at: string | null
          email_validated_by: string | null
          employee_id: string
          full_name: string
          id: string
          phone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          email_validated_at?: string | null
          email_validated_by?: string | null
          employee_id?: string
          full_name?: string
          id?: string
          phone?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string | null
          email_validated_at?: string | null
          email_validated_by?: string | null
          employee_id?: string
          full_name?: string
          id?: string
          phone?: string
          updated_at?: string
        }
        Relationships: []
      }
      reminder_logs: {
        Row: {
          appointment_id: string
          attempts: number
          channel: string
          created_at: string
          id: string
          kind: string
          provider_response: string | null
          scheduled_for: string
          sent_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          appointment_id: string
          attempts?: number
          channel: string
          created_at?: string
          id?: string
          kind: string
          provider_response?: string | null
          scheduled_for: string
          sent_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          appointment_id?: string
          attempts?: number
          channel?: string
          created_at?: string
          id?: string
          kind?: string
          provider_response?: string | null
          scheduled_for?: string
          sent_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reminder_logs_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "appointments"
            referencedColumns: ["id"]
          },
        ]
      }
      retake_access_tokens: {
        Row: {
          application_id: string
          attempts: number
          code_hash: string
          created_at: string
          expires_at: string
          id: string
          sent_at: string
          session_expires_at: string | null
          session_hash: string | null
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          application_id: string
          attempts?: number
          code_hash: string
          created_at?: string
          expires_at: string
          id?: string
          sent_at?: string
          session_expires_at?: string | null
          session_hash?: string | null
          used_at?: string | null
        }
        Update: {
          application_id?: string
          attempts?: number
          code_hash?: string
          created_at?: string
          expires_at?: string
          id?: string
          sent_at?: string
          session_expires_at?: string | null
          session_hash?: string | null
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "retake_access_tokens_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "retake_access_tokens_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
        ]
      }
      scheduling_tokens: {
        Row: {
          application_id: string
          created_at: string
          expires_at: string
          id: string
          purpose: string
          token_hash: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          application_id: string
          created_at?: string
          expires_at: string
          id?: string
          purpose?: string
          token_hash: string
          used_at?: string | null
        }
        Update: {
          application_id?: string
          created_at?: string
          expires_at?: string
          id?: string
          purpose?: string
          token_hash?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "scheduling_tokens_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scheduling_tokens_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
        ]
      }
      scorecard_weights: {
        Row: {
          id: boolean
          thresholds: NonNullable<Json>
          updated_at: string
          weights: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          thresholds?: NonNullable<Json>
          updated_at?: string
          weights?: NonNullable<Json>
        }
        Update: {
          id?: boolean
          thresholds?: NonNullable<Json>
          updated_at?: string
          weights?: NonNullable<Json>
        }
        Relationships: []
      }
      screening_attempts: {
        Row: {
          ai_result: NonNullable<Json>
          application_id: string
          attempt_number: number
          created_at: string
          id: string
          kind: string
          transcripts: NonNullable<Json>
          videos: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          ai_result?: NonNullable<Json>
          application_id: string
          attempt_number: number
          created_at?: string
          id?: string
          kind?: string
          transcripts?: NonNullable<Json>
          videos?: NonNullable<Json>
        }
        Update: {
          ai_result?: NonNullable<Json>
          application_id?: string
          attempt_number?: number
          created_at?: string
          id?: string
          kind?: string
          transcripts?: NonNullable<Json>
          videos?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "screening_attempts_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "screening_attempts_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
        ]
      }
      staff_countries: {
        Row: {
          country_code: string
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          country_code: string
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          country_code?: string
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_countries_country_code_fkey"
            columns: ["country_code"]
            isOneToOne: false
            referencedRelation: "countries"
            referencedColumns: ["code"]
          },
        ]
      }
      staff_profiles: {
        Row: {
          active: boolean
          admon_zoom_link: string | null
          created_at: string
          created_by: string | null
          email: string
          full_name: string
          last_login_at: string | null
          must_change_password: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          admon_zoom_link?: string | null
          created_at?: string
          created_by?: string | null
          email: string
          full_name?: string
          last_login_at?: string | null
          must_change_password?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          active?: boolean
          admon_zoom_link?: string | null
          created_at?: string
          created_by?: string | null
          email?: string
          full_name?: string
          last_login_at?: string | null
          must_change_password?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      training_cohort_changes: {
        Row: {
          application_id: string
          changed_at: string
          changed_by: string | null
          id: string
          new_wave_start: string | null
          old_wave_start: string | null
        }
        ComputedFields: never
        Insert: {
          application_id: string
          changed_at?: string
          changed_by?: string | null
          id?: string
          new_wave_start?: string | null
          old_wave_start?: string | null
        }
        Update: {
          application_id?: string
          changed_at?: string
          changed_by?: string | null
          id?: string
          new_wave_start?: string | null
          old_wave_start?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "training_cohort_changes_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_cohort_changes_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
        ]
      }
      training_notices: {
        Row: {
          body: string
          dedupe_key: string
          http_status: number | null
          id: string
          recipient_role: string
          requested_at: string
          requested_by: string | null
          scope: string
          status: string
          subject: string
          subject_id: string
          to_email: string
        }
        ComputedFields: never
        Insert: {
          body: string
          dedupe_key: string
          http_status?: number | null
          id?: string
          recipient_role: string
          requested_at?: string
          requested_by?: string | null
          scope: string
          status?: string
          subject: string
          subject_id: string
          to_email: string
        }
        Update: {
          body?: string
          dedupe_key?: string
          http_status?: number | null
          id?: string
          recipient_role?: string
          requested_at?: string
          requested_by?: string | null
          scope?: string
          status?: string
          subject?: string
          subject_id?: string
          to_email?: string
        }
        Relationships: []
      }
      training_requisitions: {
        Row: {
          agreed_schedule: string
          branch: string
          comments: string
          created_at: string
          created_by: string | null
          filled_application_id: string | null
          filled_at: string | null
          filled_by: string | null
          id: string
          lob_group: string
          request_date: string | null
          spot_type: string
          updated_at: string
          wave_start: string | null
        }
        ComputedFields: never
        Insert: {
          agreed_schedule?: string
          branch?: string
          comments?: string
          created_at?: string
          created_by?: string | null
          filled_application_id?: string | null
          filled_at?: string | null
          filled_by?: string | null
          id?: string
          lob_group: string
          request_date?: string | null
          spot_type?: string
          updated_at?: string
          wave_start?: string | null
        }
        Update: {
          agreed_schedule?: string
          branch?: string
          comments?: string
          created_at?: string
          created_by?: string | null
          filled_application_id?: string | null
          filled_at?: string | null
          filled_by?: string | null
          id?: string
          lob_group?: string
          request_date?: string | null
          spot_type?: string
          updated_at?: string
          wave_start?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "training_requisitions_filled_application_id_fkey"
            columns: ["filled_application_id"]
            isOneToOne: true
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_requisitions_filled_application_id_fkey"
            columns: ["filled_application_id"]
            isOneToOne: true
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
        ]
      }
      training_roster: {
        Row: {
          agreed_schedule: string
          application_id: string
          branch: string | null
          canceled_before_start: boolean
          certification: string
          certification_reason: string
          comments: string
          covers_both_shifts: boolean
          created_at: string
          day1_followup: string
          day1_notes: string
          documents: NonNullable<Json>
          hiring_date: string | null
          incorporation_confirmed: boolean
          outcome_at: string | null
          outcome_reason: string | null
          reference_call: string
          reference_called_at: string | null
          reference_called_by: string | null
          reference_details: string
          request_date: string | null
          started_at: string | null
          status: string
          updated_at: string
          updated_by: string | null
          wave_start: string | null
        }
        ComputedFields: never
        Insert: {
          agreed_schedule?: string
          application_id: string
          branch?: string | null
          canceled_before_start?: boolean
          certification?: string
          certification_reason?: string
          comments?: string
          covers_both_shifts?: boolean
          created_at?: string
          day1_followup?: string
          day1_notes?: string
          documents?: NonNullable<Json>
          hiring_date?: string | null
          incorporation_confirmed?: boolean
          outcome_at?: string | null
          outcome_reason?: string | null
          reference_call?: string
          reference_called_at?: string | null
          reference_called_by?: string | null
          reference_details?: string
          request_date?: string | null
          started_at?: string | null
          status?: string
          updated_at?: string
          updated_by?: string | null
          wave_start?: string | null
        }
        Update: {
          agreed_schedule?: string
          application_id?: string
          branch?: string | null
          canceled_before_start?: boolean
          certification?: string
          certification_reason?: string
          comments?: string
          covers_both_shifts?: boolean
          created_at?: string
          day1_followup?: string
          day1_notes?: string
          documents?: NonNullable<Json>
          hiring_date?: string | null
          incorporation_confirmed?: boolean
          outcome_at?: string | null
          outcome_reason?: string | null
          reference_call?: string
          reference_called_at?: string | null
          reference_called_by?: string | null
          reference_details?: string
          request_date?: string | null
          started_at?: string | null
          status?: string
          updated_at?: string
          updated_by?: string | null
          wave_start?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "training_roster_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: true
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_roster_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: true
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
        ]
      }
      transcripts: {
        Row: {
          application_id: string
          content: string
          created_at: string
          id: string
          slot: number
          video_id: string
        }
        ComputedFields: never
        Insert: {
          application_id: string
          content: string
          created_at?: string
          id?: string
          slot: number
          video_id: string
        }
        Update: {
          application_id?: string
          content?: string
          created_at?: string
          id?: string
          slot?: number
          video_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transcripts_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transcripts_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
          {
            foreignKeyName: "transcripts_video_id_fkey"
            columns: ["video_id"]
            isOneToOne: true
            referencedRelation: "videos"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      verification_codes: {
        Row: {
          application_id: string | null
          attempts: number
          code_hash: string
          created_at: string
          email: string
          expires_at: string
          id: string
          sent_at: string
          session_expires_at: string | null
          session_hash: string | null
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          application_id?: string | null
          attempts?: number
          code_hash: string
          created_at?: string
          email: string
          expires_at: string
          id?: string
          sent_at?: string
          session_expires_at?: string | null
          session_hash?: string | null
          used_at?: string | null
        }
        Update: {
          application_id?: string | null
          attempts?: number
          code_hash?: string
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          sent_at?: string
          session_expires_at?: string | null
          session_hash?: string | null
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "verification_codes_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "verification_codes_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
        ]
      }
      videos: {
        Row: {
          application_id: string
          audio_path: string | null
          created_at: string
          duration_seconds: number | null
          id: string
          question: string
          slot: number
          video_path: string
        }
        ComputedFields: never
        Insert: {
          application_id: string
          audio_path?: string | null
          created_at?: string
          duration_seconds?: number | null
          id?: string
          question: string
          slot: number
          video_path: string
        }
        Update: {
          application_id?: string
          audio_path?: string | null
          created_at?: string
          duration_seconds?: number | null
          id?: string
          question?: string
          slot?: number
          video_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "videos_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "videos_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
        ]
      }
      work_references: {
        Row: {
          application_id: string
          company: string
          country_code: string | null
          created_at: string
          currently_working: boolean
          end_date: string | null
          id: string
          may_contact: boolean
          position: string
          reason_for_leaving: string
          slot: number
          start_date: string | null
          supervisor_email: string
          supervisor_name: string
          supervisor_phone: string
          supervisor_position: string | null
          updated_at: string
          verification_notes: string
          verification_status: string
        }
        ComputedFields: never
        Insert: {
          application_id: string
          company?: string
          country_code?: string | null
          created_at?: string
          currently_working?: boolean
          end_date?: string | null
          id?: string
          may_contact?: boolean
          position?: string
          reason_for_leaving?: string
          slot: number
          start_date?: string | null
          supervisor_email?: string
          supervisor_name?: string
          supervisor_phone?: string
          supervisor_position?: string | null
          updated_at?: string
          verification_notes?: string
          verification_status?: string
        }
        Update: {
          application_id?: string
          company?: string
          country_code?: string | null
          created_at?: string
          currently_working?: boolean
          end_date?: string | null
          id?: string
          may_contact?: boolean
          position?: string
          reason_for_leaving?: string
          slot?: number
          start_date?: string | null
          supervisor_email?: string
          supervisor_name?: string
          supervisor_phone?: string
          supervisor_position?: string | null
          updated_at?: string
          verification_notes?: string
          verification_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_references_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_references_application_id_fkey"
            columns: ["application_id"]
            isOneToOne: false
            referencedRelation: "manager_second_filter_busy"
            referencedColumns: ["application_id"]
          },
        ]
      }
    }
    Views: {
      manager_second_filter_busy: {
        Row: {
          application_id: string | null
          ends_at: string | null
          manager_id: string | null
          starts_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      book_admon_slot: {
        Args: {
          p_agenda: string
          p_email: string
          p_lead: string
          p_name: string
          p_phone: string
          p_start: string
        }
        Returns: string
      }
      book_appointment: {
        Args: {
          _application_id: string
          _candidate_timezone: string
          _ends_at: string
          _interviewer_id: string
          _meeting_link: string
          _notes?: string
          _starts_at: string
          _upcoming_only?: boolean
        }
        Returns: string
      }
      claim_call_booking_application: {
        Args: {
          _country: string
          _country_code: string
          _email: string
          _full_name: string
          _phone_country_code: string
          _phone_e164: string
        }
        Returns: {
          app_archived: boolean
          app_id: string
          app_status: string
          was_created: boolean
        }[]
      }
      claim_onboarding_email: {
        Args: {
          p_id: string
          p_key: string
          p_kind: string
          p_manual: boolean
          p_to: string
        }
        Returns: string
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_active_staff: { Args: { _user_id: string }; Returns: boolean }
      manager_ff_start: { Args: { _result: Json }; Returns: string }
      submit_screening: { Args: { _application_id: string }; Returns: number }
    }
    Enums: {
      app_role:
        | "admin"
        | "recruiter"
        | "viewer"
        | "evaluator"
        | "recruitment"
        | "manager"
        | "applicant"
        | "trainer"
        | "generalista"
        | "operations_manager"
        | "technical_interviewer"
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
      app_role: [
        "admin",
        "recruiter",
        "viewer",
        "evaluator",
        "recruitment",
        "manager",
        "applicant",
        "trainer",
        "generalista",
        "operations_manager",
        "technical_interviewer",
      ],
    },
  },
} as const
