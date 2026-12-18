-- Tabelas do Premium Machines dentro do BOR (migração do Machines para o Machine Management, 18/12/2026).
-- Mesmas colunas e tipos do Machines (enum vira text), sem credencial (users sem pin_hash).
-- Alimentadas por BOR2/scripts/machines-legado-sync.py até o desligamento do Machines; depois, o BOR grava aqui.
CREATE SCHEMA IF NOT EXISTS machines;

CREATE TABLE machines."users" (
    "id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "nome" character varying(255) NOT NULL,
    "email" character varying(255),
    "role" character varying(50) NOT NULL,
    "can_view_dashboard" boolean DEFAULT false,
    "can_view_map" boolean DEFAULT false,
    "can_manage_sites" boolean DEFAULT false,
    "can_manage_machines" boolean DEFAULT false,
    "can_register_events" boolean DEFAULT false,
    "can_approve_events" boolean DEFAULT false,
    "can_view_financial" boolean DEFAULT false,
    "can_manage_suppliers" boolean DEFAULT false,
    "can_manage_users" boolean DEFAULT false,
    "can_view_logs" boolean DEFAULT false,
    "supplier_id" uuid,
    "validado" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT now(),
    "updated_at" timestamp with time zone DEFAULT now(),
    PRIMARY KEY (id)
);
CREATE TABLE machines."suppliers" (
    "id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "nome" character varying(255) NOT NULL,
    "email" character varying(255),
    "telefone" character varying(20),
    "ativo" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT now(),
    "updated_at" timestamp with time zone DEFAULT now(),
    "supplier_type" character varying(20) DEFAULT 'rental'::character varying,
    "archived" boolean DEFAULT false,
    PRIMARY KEY (id)
);
CREATE TABLE machines."machine_types" (
    "id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "nome" character varying(255) NOT NULL,
    "icon" character varying(50),
    "created_at" timestamp with time zone DEFAULT now(),
    "is_attachment" boolean NOT NULL DEFAULT false,
    "updated_at" timestamp with time zone DEFAULT now(),
    PRIMARY KEY (id)
);
CREATE TABLE machines."supplier_machine_type_rates" (
    "id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "supplier_id" uuid NOT NULL,
    "machine_type_id" uuid NOT NULL,
    "daily_rate" numeric,
    "weekly_rate" numeric,
    "four_week_rate" numeric,
    "override_daily_rate" numeric,
    "override_weekly_rate" numeric,
    "override_four_week_rate" numeric,
    "effective_from" date NOT NULL,
    "created_at" timestamp with time zone DEFAULT now(),
    "updated_at" timestamp with time zone DEFAULT now(),
    PRIMARY KEY (id)
);
CREATE TABLE machines."sites" (
    "id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "title" character varying(255) NOT NULL,
    "address" text NOT NULL,
    "latitude" numeric(10,8) NOT NULL,
    "longitude" numeric(11,8) NOT NULL,
    "geocoding_confidence" numeric(3,2),
    "place_type" character varying(100),
    "city" character varying(255),
    "state" character varying(100),
    "country" character varying(100) DEFAULT 'Brasil'::character varying,
    "ativo" boolean DEFAULT true,
    "notas" text,
    "created_at" timestamp with time zone DEFAULT now(),
    "updated_at" timestamp with time zone DEFAULT now(),
    "is_headquarters" boolean DEFAULT false,
    PRIMARY KEY (id)
);
CREATE TABLE machines."machines" (
    "id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "unit_number" character varying(50) NOT NULL,
    "machine_type_id" uuid NOT NULL,
    "ownership_type" character varying(20) NOT NULL,
    "supplier_id" uuid,
    "billing_type" character varying(20),
    "daily_rate" numeric(15,2),
    "weekly_rate" numeric(15,2),
    "monthly_rate" numeric(15,2),
    "current_site_id" uuid,
    "status" character varying(50) DEFAULT 'available'::character varying,
    "notas" text,
    "ativo" boolean DEFAULT true,
    "created_at" timestamp with time zone DEFAULT now(),
    "updated_at" timestamp with time zone DEFAULT now(),
    PRIMARY KEY (id)
);
CREATE TABLE machines."allocation_events" (
    "id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "event_type" character varying(50) NOT NULL,
    "machine_id" uuid,
    "site_id" uuid,
    "extension_id" uuid,
    "event_date" timestamp with time zone NOT NULL,
    "end_date" timestamp with time zone,
    "downtime_reason" character varying(100),
    "downtime_description" text,
    "status" character varying(20) DEFAULT 'pending'::character varying,
    "approved_by" uuid,
    "approved_at" timestamp with time zone,
    "rejection_reason" text,
    "corrects_event_id" uuid,
    "correction_description" text,
    "created_by" uuid NOT NULL,
    "notas" text,
    "created_at" timestamp with time zone DEFAULT now(),
    "updated_at" timestamp with time zone DEFAULT now(),
    "supplier_id" uuid,
    "construction_type" character varying(20),
    "lot_building_number" character varying(50),
    "has_refueling" boolean NOT NULL DEFAULT false,
    "machine_type_id" uuid,
    "sharepoint_links" jsonb DEFAULT '[]'::jsonb,
    "requested_by_name" character varying(100),
    "requested_at" timestamp with time zone,
    "validated_by_name" character varying(100),
    "validated_at" timestamp with time zone,
    "gera_backcharge" boolean,
    "backcharge_suppliers" jsonb,
    "subcontractor_receipt_links" jsonb,
    "used_by" jsonb,
    "allocation_subcontractors" jsonb,
    "additional_maintenance_interventions" jsonb DEFAULT '[]'::jsonb,
    PRIMARY KEY (id)
);
CREATE TABLE machines."allocation_event_confirmations" (
    "id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "event_id" uuid NOT NULL,
    "confirmed_by" uuid NOT NULL,
    "confirmed_at" timestamp with time zone NOT NULL DEFAULT now(),
    "attachment_url" text NOT NULL,
    "attachment_name" text,
    "created_at" timestamp with time zone NOT NULL DEFAULT now(),
    PRIMARY KEY (id)
);
CREATE TABLE machines."email_recipients" (
    "id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "email" text NOT NULL,
    "nome" text NOT NULL,
    "lista" text NOT NULL,
    "active" boolean NOT NULL DEFAULT true,
    "created_at" timestamp with time zone NOT NULL DEFAULT now(),
    PRIMARY KEY (id)
);
CREATE TABLE machines."audit_logs" (
    "id" uuid NOT NULL DEFAULT gen_random_uuid(),
    "entidade" character varying(100) NOT NULL,
    "entidade_id" uuid NOT NULL,
    "acao" character varying(50) NOT NULL,
    "dados_antes" jsonb,
    "dados_depois" jsonb,
    "usuario_id" uuid,
    "created_at" timestamp with time zone DEFAULT now(),
    PRIMARY KEY (id)
);
ALTER TABLE machines."users" ADD CONSTRAINT "fk_users_supplier" FOREIGN KEY (supplier_id) REFERENCES machines."suppliers"(id) ON DELETE SET NULL;
ALTER TABLE machines."supplier_machine_type_rates" ADD CONSTRAINT "supplier_machine_type_rates_machine_type_id_fkey" FOREIGN KEY (machine_type_id) REFERENCES machines."machine_types"(id);
ALTER TABLE machines."supplier_machine_type_rates" ADD CONSTRAINT "supplier_machine_type_rates_supplier_id_fkey" FOREIGN KEY (supplier_id) REFERENCES machines."suppliers"(id);
ALTER TABLE machines."machines" ADD CONSTRAINT "machines_current_site_id_fkey" FOREIGN KEY (current_site_id) REFERENCES machines."sites"(id) ON DELETE SET NULL;
ALTER TABLE machines."machines" ADD CONSTRAINT "machines_machine_type_id_fkey" FOREIGN KEY (machine_type_id) REFERENCES machines."machine_types"(id) ON DELETE RESTRICT;
ALTER TABLE machines."machines" ADD CONSTRAINT "machines_supplier_id_fkey" FOREIGN KEY (supplier_id) REFERENCES machines."suppliers"(id) ON DELETE SET NULL;
ALTER TABLE machines."allocation_events" ADD CONSTRAINT "allocation_events_approved_by_fkey" FOREIGN KEY (approved_by) REFERENCES machines."users"(id) ON DELETE SET NULL;
ALTER TABLE machines."allocation_events" ADD CONSTRAINT "allocation_events_corrects_event_id_fkey" FOREIGN KEY (corrects_event_id) REFERENCES machines."allocation_events"(id) ON DELETE SET NULL;
ALTER TABLE machines."allocation_events" ADD CONSTRAINT "allocation_events_created_by_fkey" FOREIGN KEY (created_by) REFERENCES machines."users"(id) ON DELETE RESTRICT;
ALTER TABLE machines."allocation_events" ADD CONSTRAINT "allocation_events_extension_id_fkey" FOREIGN KEY (extension_id) REFERENCES machines."machines"(id);
ALTER TABLE machines."allocation_events" ADD CONSTRAINT "allocation_events_machine_id_fkey" FOREIGN KEY (machine_id) REFERENCES machines."machines"(id) ON DELETE RESTRICT;
ALTER TABLE machines."allocation_events" ADD CONSTRAINT "allocation_events_machine_type_id_fkey" FOREIGN KEY (machine_type_id) REFERENCES machines."machine_types"(id) ON DELETE SET NULL;
ALTER TABLE machines."allocation_events" ADD CONSTRAINT "allocation_events_site_id_fkey" FOREIGN KEY (site_id) REFERENCES machines."sites"(id) ON DELETE RESTRICT;
ALTER TABLE machines."allocation_events" ADD CONSTRAINT "allocation_events_supplier_id_fkey" FOREIGN KEY (supplier_id) REFERENCES machines."suppliers"(id) ON DELETE SET NULL;
ALTER TABLE machines."allocation_event_confirmations" ADD CONSTRAINT "allocation_event_confirmations_confirmed_by_fkey" FOREIGN KEY (confirmed_by) REFERENCES machines."users"(id);
ALTER TABLE machines."allocation_event_confirmations" ADD CONSTRAINT "allocation_event_confirmations_event_id_fkey" FOREIGN KEY (event_id) REFERENCES machines."allocation_events"(id) ON DELETE CASCADE;
ALTER TABLE machines."audit_logs" ADD CONSTRAINT "audit_logs_usuario_id_fkey" FOREIGN KEY (usuario_id) REFERENCES machines."users"(id) ON DELETE SET NULL;
CREATE INDEX idx_events_type ON machines."allocation_events" USING btree (event_type);
CREATE INDEX idx_events_machine ON machines."allocation_events" USING btree (machine_id);
CREATE INDEX idx_events_site ON machines."allocation_events" USING btree (site_id);
CREATE INDEX idx_events_date ON machines."allocation_events" USING btree (event_date DESC);
CREATE INDEX idx_events_status ON machines."allocation_events" USING btree (status);
CREATE INDEX idx_events_created_by ON machines."allocation_events" USING btree (created_by);
CREATE INDEX idx_events_corrects ON machines."allocation_events" USING btree (corrects_event_id);
CREATE INDEX idx_events_supplier ON machines."allocation_events" USING btree (supplier_id);
CREATE INDEX idx_events_construction_type ON machines."allocation_events" USING btree (construction_type);
CREATE INDEX idx_events_lot_building_number ON machines."allocation_events" USING btree (lot_building_number);
CREATE INDEX idx_events_machine_type ON machines."allocation_events" USING btree (machine_type_id);
CREATE INDEX idx_audit_logs_entidade ON machines."audit_logs" USING btree (entidade, entidade_id);
CREATE INDEX idx_audit_logs_usuario ON machines."audit_logs" USING btree (usuario_id);
CREATE INDEX idx_audit_logs_created_at ON machines."audit_logs" USING btree (created_at DESC);
CREATE INDEX idx_machine_types_nome ON machines."machine_types" USING btree (nome);
CREATE INDEX idx_machine_types_is_attachment ON machines."machine_types" USING btree (is_attachment);
CREATE INDEX idx_machines_unit_number ON machines."machines" USING btree (unit_number);
CREATE INDEX idx_machines_type ON machines."machines" USING btree (machine_type_id);
CREATE INDEX idx_machines_ownership ON machines."machines" USING btree (ownership_type);
CREATE INDEX idx_machines_supplier ON machines."machines" USING btree (supplier_id);
CREATE INDEX idx_machines_status ON machines."machines" USING btree (status);
CREATE INDEX idx_machines_current_site ON machines."machines" USING btree (current_site_id);
CREATE INDEX idx_machines_machine_type_id ON machines."machines" USING btree (machine_type_id);
CREATE INDEX idx_sites_title ON machines."sites" USING btree (title);
CREATE INDEX idx_sites_ativo ON machines."sites" USING btree (ativo);
CREATE INDEX idx_sites_location ON machines."sites" USING btree (latitude, longitude);
CREATE INDEX idx_sites_city ON machines."sites" USING btree (city);
CREATE INDEX idx_sites_headquarters ON machines."sites" USING btree (is_headquarters) WHERE (is_headquarters = true);
CREATE INDEX idx_supplier_machine_type_rates_lookup ON machines."supplier_machine_type_rates" USING btree (supplier_id, machine_type_id, effective_from DESC);
CREATE INDEX idx_suppliers_nome ON machines."suppliers" USING btree (nome);
CREATE INDEX idx_suppliers_ativo ON machines."suppliers" USING btree (ativo);
CREATE INDEX idx_suppliers_archived ON machines."suppliers" USING btree (archived);
CREATE INDEX idx_users_role ON machines."users" USING btree (role);
CREATE INDEX idx_users_nome ON machines."users" USING btree (nome);
CREATE INDEX idx_users_validado ON machines."users" USING btree (validado);
CREATE INDEX idx_users_email ON machines."users" USING btree (email);
CREATE INDEX idx_users_supplier_id ON machines."users" USING btree (supplier_id);
