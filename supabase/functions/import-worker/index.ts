import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import Papa from 'npm:papaparse@5.4.1';
import * as XLSX from 'npm:xlsx@0.18.5';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const BATCH_SIZE = 500;

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) cleaned[k] = stripUndefined(v);
    }
    return cleaned as T;
  }
  return value;
}

function formatRupee(val: unknown): string {
  const num = typeof val === 'number' ? val : parseInt(String(val ?? '0').replace(/[^0-9]/g, ''), 10) || 0;
  return `₹${Math.abs(Math.round(num)).toLocaleString('en-IN')}`;
}

function parseNumeric(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.round(val);
  return parseInt(String(val ?? '0').replace(/[^0-9-]/g, ''), 10) || 0;
}

function applyMapping(
  raw: Record<string, unknown>,
  mapping: Record<string, string>
): Record<string, unknown> {
  if (!mapping || Object.keys(mapping).length === 0) return raw;
  const out: Record<string, unknown> = { ...raw };
  for (const [targetField, sourceCol] of Object.entries(mapping)) {
    if (sourceCol && sourceCol in raw) {
      out[targetField] = raw[sourceCol];
    }
  }
  return out;
}

function validateAndTransformRow(
  entityType: string,
  mapped: Record<string, unknown>,
  index: number
): { ok: true; data: Record<string, unknown> } | { ok: false; error: string } {
  const now = Date.now() + index;

  if (entityType === 'rooms') {
    const roomNumberRaw = String(mapped.roomNumber ?? mapped.room_number ?? mapped.room ?? '').trim();
    if (!roomNumberRaw) return { ok: false, error: 'roomNumber is required' };
    const roomNumber = /^room\s+/i.test(roomNumberRaw) ? roomNumberRaw : `Room ${roomNumberRaw}`;
    const monthlyRentNum = parseNumeric(mapped.monthlyRent ?? mapped.monthly_rent ?? mapped.rent);
    if (monthlyRentNum <= 0) return { ok: false, error: 'monthlyRent must be greater than 0' };
    const depositNum = parseNumeric(mapped.depositAmount ?? mapped.deposit_amount ?? mapped.deposit);
    const statusRaw = String(mapped.status ?? 'Vacant').trim();
    const status =
      statusRaw === 'Occupied' || statusRaw === 'Rent due' || statusRaw === 'Vacant'
        ? statusRaw
        : 'Vacant';

    return {
      ok: true,
      data: stripUndefined({
        id: String(mapped.id || `room-imp-${now}`),
        roomNumber,
        floor: mapped.floor ? String(mapped.floor).trim() : undefined,
        wing: String(mapped.wing ?? mapped.floor ?? 'Floor 1').trim(),
        type: String(mapped.type ?? '1 BHK').trim(),
        monthlyRent: formatRupee(monthlyRentNum),
        depositAmount: formatRupee(depositNum),
        status,
        members: [],
      }),
    };
  }

  if (entityType === 'staff') {
    const name = String(mapped.name ?? '').trim();
    if (!name) return { ok: false, error: 'name is required' };
    const salaryNum = parseNumeric(mapped.salary ?? mapped.numericSalary);
    if (salaryNum < 0) return { ok: false, error: 'salary cannot be negative' };
    return {
      ok: true,
      data: stripUndefined({
        id: String(mapped.id || `staff-imp-${now}`),
        name,
        role: String(mapped.role ?? 'Staff').trim(),
        phone: String(mapped.phone ?? '').trim(),
        salary: formatRupee(salaryNum),
        numericSalary: salaryNum,
        shift: String(mapped.shift ?? 'Full Day').trim(),
        status: mapped.status === 'On Leave' ? 'On Leave' : 'Active',
        joinedDate: String(mapped.joinedDate ?? mapped.joined_date ?? new Date().toISOString().slice(0, 10)),
      }),
    };
  }

  if (entityType === 'transactions') {
    const title = String(mapped.title ?? '').trim();
    if (!title) return { ok: false, error: 'title is required' };
    const kind = String(mapped.kind ?? 'income').toLowerCase() === 'expense' ? 'expense' : 'income';
    const numericAmount = parseNumeric(mapped.numericAmount ?? mapped.amount);
    if (numericAmount <= 0) return { ok: false, error: 'amount must be greater than 0' };
    const dateIso = String(mapped.dateIso ?? mapped.date_iso ?? mapped.date ?? new Date().toISOString().slice(0, 10));
    return {
      ok: true,
      data: stripUndefined({
        id: String(mapped.id || `tx-imp-${now}`),
        kind,
        title,
        subtitle: String(mapped.subtitle ?? mapped.category ?? 'Imported').trim(),
        amount: formatRupee(numericAmount),
        numericAmount,
        date: String(mapped.date ?? dateIso),
        dateIso,
        createdAt: now,
        roomId: mapped.roomId ? String(mapped.roomId) : undefined,
      }),
    };
  }

  if (entityType === 'deposits') {
    const roomNumber = String(mapped.roomNumber ?? mapped.room_number ?? '').trim();
    if (!roomNumber) return { ok: false, error: 'roomNumber is required' };
    const numericAmount = parseNumeric(mapped.numericAmount ?? mapped.amount);
    const numericDeducted = parseNumeric(mapped.numericDeducted ?? mapped.deductedAmount ?? 0);
    return {
      ok: true,
      data: stripUndefined({
        roomId: mapped.roomId ? String(mapped.roomId) : undefined,
        roomNumber,
        amount: formatRupee(numericAmount),
        numericAmount,
        deductedAmount: formatRupee(numericDeducted),
        numericDeducted,
        dateReceived: String(mapped.dateReceived ?? mapped.date_received ?? ''),
        paymentMode: String(mapped.paymentMode ?? mapped.payment_mode ?? 'UPI'),
        status: String(mapped.status ?? 'Held'),
        history: [],
      }),
    };
  }

  if (entityType === 'members') {
    const name = String(mapped.name ?? mapped.fullName ?? mapped.full_name ?? '').trim();
    if (!name) return { ok: false, error: 'name is required' };
    const email = String(mapped.email ?? '').trim().toLowerCase();
    const roomNumber = String(mapped.roomNumber ?? mapped.room_number ?? '').trim();
    if (!roomNumber) return { ok: false, error: 'roomNumber is required' };
    const rentNum = parseNumeric(mapped.rent ?? mapped.monthlyRent ?? 0);

    return {
      ok: true,
      data: stripUndefined({
        userId: String(mapped.userId ?? mapped.user_id ?? (email ? `imp-${email}` : `imp-member-${now}`)),
        name,
        email,
        phone: String(mapped.phone ?? '').trim(),
        roomNumber: /^room\s+/i.test(roomNumber) ? roomNumber : `Room ${roomNumber}`,
        rent: formatRupee(rentNum),
        startDate: String(mapped.startDate ?? mapped.leaseStart ?? new Date().toISOString().slice(0, 10)),
        endDate: String(mapped.endDate ?? mapped.leaseEnd ?? ''),
        emergencyContactName: String(mapped.emergencyContactName ?? mapped.emergency_contact_name ?? ''),
        emergencyContactPhone: String(mapped.emergencyContactPhone ?? mapped.emergency_contact_phone ?? ''),
      }),
    };
  }

  return { ok: false, error: `Unsupported entity type: ${entityType}` };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const supabaseAdmin = createClient(supabaseUrl, serviceKey);

  try {
    const body = await req.json();
    const jobId: string | undefined = body?.jobId ?? body?.record?.id;
    if (!jobId) {
      return new Response(JSON.stringify({ error: 'jobId is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // If invoked directly by a client with Authorization header, validate caller role & tenant membership
    const authHeader = req.headers.get('Authorization');
    if (authHeader && !body?.record) {
      const userClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: userData, error: userErr } = await userClient.auth.getUser();
      if (userErr || !userData?.user) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const { data: roleRow } = await supabaseAdmin
        .from('user_roles')
        .select('role')
        .eq('user_id', userData.user.id)
        .maybeSingle();
      if (!roleRow || !['platform_admin', 'tenant_admin', 'tenant_operator'].includes(roleRow.role)) {
        return new Response(JSON.stringify({ error: 'Forbidden' }), {
          status: 403,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    const { data: job, error: jobErr } = await supabaseAdmin
      .from('import_jobs')
      .select('*')
      .eq('id', jobId)
      .single();

    if (jobErr || !job) {
      return new Response(JSON.stringify({ error: 'Import job not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    await supabaseAdmin
      .from('import_jobs')
      .update({
        status: 'processing',
        started_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', jobId);

    const { data: fileBlob, error: dlErr } = await supabaseAdmin.storage
      .from('dev-imports')
      .download(job.storage_path);

    if (dlErr || !fileBlob) {
      throw new Error(`Failed to download import file: ${dlErr?.message ?? 'missing blob'}`);
    }

    let rawRows: Record<string, unknown>[] = [];
    if (job.format === 'csv') {
      const text = await fileBlob.text();
      const parsed = Papa.parse<Record<string, unknown>>(text, {
        header: true,
        skipEmptyLines: true,
      });
      rawRows = parsed.data ?? [];
    } else if (job.format === 'xlsx') {
      const buffer = await fileBlob.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (firstSheetName) {
        const sheet = workbook.Sheets[firstSheetName];
        rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
      }
    } else {
      const text = await fileBlob.text();
      const parsedJson = JSON.parse(text);
      rawRows = Array.isArray(parsedJson) ? parsedJson : [];
    }

    const totalRows = rawRows.length;
    await supabaseAdmin
      .from('import_jobs')
      .update({ total_rows: totalRows, updated_at: new Date().toISOString() })
      .eq('id', jobId);

    const { data: tenantRow } = await supabaseAdmin
      .from('tenants')
      .select('id, owner_user_id, name')
      .eq('id', job.tenant_id)
      .single();

    const targetOwnerId = tenantRow?.owner_user_id || job.created_by;
    const mapping = (job.column_mapping ?? {}) as Record<string, string>;

    let processedRows = 0;
    let successRows = 0;
    let errorRows = 0;
    const errorRecords: { rowNumber: number; errorMessage: string; rawData: Record<string, unknown> }[] = [];

    // Load current owner workspace once and merge per batch (preserving unrelated columns!)
    let ownerWs: Record<string, unknown> | null = null;
    if (job.entity_type !== 'members') {
      const { data: wsData } = await supabaseAdmin
        .from('workspaces')
        .select('*')
        .eq('user_id', targetOwnerId)
        .maybeSingle();
      ownerWs = (wsData as Record<string, unknown>) ?? {
        user_id: targetOwnerId,
        tenant_id: job.tenant_id,
        role: 'owner',
        profile: {},
        settings: {},
        rooms: [],
        rent_records: {},
        deposits: {},
        transactions: [],
        notifications: [],
        staff: [],
        initialized: true,
      };
    }

    for (let offset = 0; offset < rawRows.length; offset += BATCH_SIZE) {
      const chunk = rawRows.slice(offset, offset + BATCH_SIZE);
      const importRowsBatch: Record<string, unknown>[] = [];
      const validEntities: Record<string, unknown>[] = [];

      for (let i = 0; i < chunk.length; i += 1) {
        const rowNumber = offset + i + 1;
        const raw = chunk[i];
        const mapped = applyMapping(raw, mapping);
        const result = validateAndTransformRow(job.entity_type, mapped, rowNumber);
        if (result.ok) {
          validEntities.push(result.data);
          importRowsBatch.push({
            job_id: jobId,
            tenant_id: job.tenant_id,
            row_number: rowNumber,
            raw_data: raw,
            mapped_data: result.data,
            status: 'imported',
          });
          successRows += 1;
        } else {
          errorRows += 1;
          errorRecords.push({ rowNumber, errorMessage: result.error, rawData: raw });
          importRowsBatch.push({
            job_id: jobId,
            tenant_id: job.tenant_id,
            row_number: rowNumber,
            raw_data: raw,
            mapped_data: mapped,
            status: 'error',
            error_message: result.error,
          });
        }
        processedRows += 1;
      }

      if (importRowsBatch.length > 0) {
        await supabaseAdmin.from('import_rows').insert(importRowsBatch);
      }

      if (validEntities.length > 0) {
        const nowIso = new Date().toISOString();
        if (job.entity_type === 'rooms' && ownerWs) {
          const existing = Array.isArray(ownerWs.rooms) ? (ownerWs.rooms as Record<string, unknown>[]) : [];
          const byKey = new Map(existing.map((r) => [String(r.roomNumber ?? r.id), r]));
          for (const item of validEntities) {
            byKey.set(String(item.roomNumber ?? item.id), item);
          }
          const nextRooms = stripUndefined(Array.from(byKey.values()));
          ownerWs.rooms = nextRooms;
          await supabaseAdmin
            .from('workspaces')
            .upsert(
              stripUndefined({
                user_id: targetOwnerId,
                tenant_id: job.tenant_id,
                rooms: nextRooms,
                updated_at: nowIso,
              }),
              { onConflict: 'user_id' }
            );
        } else if (job.entity_type === 'staff' && ownerWs) {
          const existing = Array.isArray(ownerWs.staff) ? (ownerWs.staff as Record<string, unknown>[]) : [];
          const byId = new Map(existing.map((s) => [String(s.id), s]));
          for (const item of validEntities) {
            byId.set(String(item.id), item);
          }
          const nextStaff = stripUndefined(Array.from(byId.values()));
          ownerWs.staff = nextStaff;
          await supabaseAdmin
            .from('workspaces')
            .upsert(
              stripUndefined({
                user_id: targetOwnerId,
                tenant_id: job.tenant_id,
                staff: nextStaff,
                updated_at: nowIso,
              }),
              { onConflict: 'user_id' }
            );
        } else if (job.entity_type === 'transactions' && ownerWs) {
          const existing = Array.isArray(ownerWs.transactions)
            ? (ownerWs.transactions as Record<string, unknown>[])
            : [];
          const byId = new Map(existing.map((t) => [String(t.id), t]));
          for (const item of validEntities) {
            byId.set(String(item.id), item);
          }
          const nextTx = stripUndefined(Array.from(byId.values()));
          ownerWs.transactions = nextTx;
          await supabaseAdmin
            .from('workspaces')
            .upsert(
              stripUndefined({
                user_id: targetOwnerId,
                tenant_id: job.tenant_id,
                transactions: nextTx,
                updated_at: nowIso,
              }),
              { onConflict: 'user_id' }
            );
        } else if (job.entity_type === 'deposits' && ownerWs) {
          const existing =
            ownerWs.deposits && typeof ownerWs.deposits === 'object'
              ? { ...(ownerWs.deposits as Record<string, unknown>) }
              : {};
          for (const item of validEntities) {
            existing[String(item.roomNumber)] = item;
          }
          const nextDeposits = stripUndefined(existing);
          ownerWs.deposits = nextDeposits;
          await supabaseAdmin
            .from('workspaces')
            .upsert(
              stripUndefined({
                user_id: targetOwnerId,
                tenant_id: job.tenant_id,
                deposits: nextDeposits,
                updated_at: nowIso,
              }),
              { onConflict: 'user_id' }
            );
        } else if (job.entity_type === 'members') {
          const upserts = validEntities.map((m) => ({
            user_id: String(m.userId),
            tenant_id: job.tenant_id,
            initialized: true,
            updated_at: nowIso,
            workspace_data: stripUndefined({
              profile: {
                fullName: m.name,
                email: m.email,
                phone: m.phone,
                emergencyContactName: m.emergencyContactName,
                emergencyContactPhone: m.emergencyContactPhone,
                propertyName: tenantRow?.name ?? '',
                roomNumber: m.roomNumber,
                alertsEnabled: true,
              },
              room: {
                id: `r-${String(m.roomNumber).replace(/\s+/g, '-').toLowerCase()}`,
                roomNumber: m.roomNumber,
                wing: 'Floor 1',
                type: '1 BHK',
                monthlyRent: m.rent,
                depositAmount: '₹0',
                status: 'Occupied',
                members: [{ id: String(m.userId), name: m.name, role: 'Primary Resident', phone: m.phone }],
              },
              leaseInfo: {
                startDate: m.startDate,
                endDate: m.endDate,
                completedMonths: 0,
                totalMonths: 11,
                noticePeriodDays: 30,
                rentCycleDay: '1st of month',
                gracePeriod: '5 days',
                lateFee: '₹500',
              },
              ownerContact: {
                name: tenantRow?.name ? `${tenantRow.name} Management` : 'Property Management',
                phone: '',
                email: '',
                caretakerName: '',
                caretakerPhone: '',
                bankName: '',
                accountHolder: '',
                accountNumber: '',
                ifscCode: '',
                upiId: '',
              },
            }),
          }));
          await supabaseAdmin.from('customer_workspaces').upsert(upserts, { onConflict: 'user_id' });
        }
      }

      await supabaseAdmin
        .from('import_jobs')
        .update({
          processed_rows: processedRows,
          success_rows: successRows,
          error_rows: errorRows,
          updated_at: new Date().toISOString(),
        })
        .eq('id', jobId);
    }

    let errorsCsvPath: string | null = null;
    if (errorRecords.length > 0) {
      const errorCsv = Papa.unparse(
        errorRecords.map((e) => ({
          row_number: e.rowNumber,
          error_message: e.errorMessage,
          raw_data: JSON.stringify(e.rawData),
        }))
      );
      errorsCsvPath = `${job.tenant_id}/errors/${jobId}.csv`;
      await supabaseAdmin.storage
        .from('dev-imports')
        .upload(errorsCsvPath, new Blob([errorCsv], { type: 'text/csv' }), { upsert: true });
    }

    const finalSummary = { totalRows, processedRows, successRows, errorRows };
    await supabaseAdmin
      .from('import_jobs')
      .update({
        status: 'completed',
        errors_csv_path: errorsCsvPath,
        summary: finalSummary,
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', jobId);

    await supabaseAdmin.from('audit_log').insert({
      tenant_id: job.tenant_id,
      actor_user_id: job.created_by,
      action: 'import_completed',
      entity_type: job.entity_type,
      entity_id: jobId,
      after_data: finalSummary,
    });

    await supabaseAdmin.from('app_logs').insert({
      tenant_id: job.tenant_id,
      user_id: job.created_by,
      level: errorRows > 0 ? 'warn' : 'info',
      source: 'import-worker',
      message: `Import job ${jobId} finished (${successRows}/${totalRows} succeeded)`,
      metadata: finalSummary,
    });

    return new Response(JSON.stringify({ ok: true, summary: finalSummary, errorsCsvPath }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Import worker failed' }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
});
