<?php

namespace App\Http\Controllers;


use App\Models\Iku;
use App\Models\IndikatorKeberhasilan;
use App\Models\RincianAnggaran;
use App\Models\RkatDetail;
use App\Models\RkatHeader;
use App\Models\RkatRabItem;
use App\Models\TahunAnggaran;
use App\Models\Unit;
use App\Models\ApprovalPathStep;
use App\Models\Karyawan;
use App\Models\RkatKomentar;
use App\Models\JenisKegiatanOption;
use App\Support\DatabaseErrorMessage;
use App\Http\Controllers\Concerns\PreservesPagination;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;
use Barryvdh\DomPDF\Facade\Pdf;
use Carbon\Carbon;
use Inertia\Inertia;

class RkatController extends Controller
{
    use PreservesPagination;

    public function create(Request $request)
    {
        Log::debug('[RKAT] Permintaan Halaman Buat oleh User: ' . Auth::id());

        // JIKA TIDAK ADA TAHUN YANG DIBUKA (Drafting atau Submission):
        $tahunAnggarans = TahunAnggaran::query()
            ->select(['id_tahun', 'tahun_anggaran', 'status_rkat', 'indikator_labels'])
            ->whereIn('status_rkat', ['Drafting', 'Submission'], 'and', false)
            ->orderBy('tahun_anggaran', 'desc')
            ->get();

        if ($tahunAnggarans->isEmpty()) {
            return $this->redirectToPaginatedList($request, 'rkat', 'daftar-ajuan.index')->with('error', 'Maaf, periode penginputan RKAT saat ini sedang ditutup atau sudah melewati batas waktu.');
        }

        $units = Unit::query()->select(['id_unit', 'kode_unit', 'nama_unit'])->orderBy('kode_unit', 'asc')->get();
        $akunAnggarans = RincianAnggaran::query()->select(['kode_anggaran', 'nama_anggaran', 'nominal', 'satuan'])->orderBy('kode_anggaran', 'asc')->get();
        $ikus = Iku::query()->select(['id_iku', 'nama_iku', 'tahun_anggaran'])->with(['ikks:id_ikk,id_iku,nama_ikk'])->orderBy('id_iku', 'asc')->get();
        $karyawans = Karyawan::query()
            ->where('is_aktif', true)
            ->orderBy('nama', 'asc')
            ->get(['id_karyawan', 'nik', 'nama', 'jabatan', 'id_unit']);

        Log::debug('[RKAT] Data Master Dimuat', [
            'tahun_count' => $tahunAnggarans->count(),
            'unit_count' => $units->count(),
            'akun_count' => $akunAnggarans->count(),
            'iku_count' => $ikus->count(),
            'karyawan_count' => $karyawans->count(),
        ]);

        return Inertia::render('Rkat/Create', [
            'tahunAnggarans' => $tahunAnggarans,
            'units' => $units,
            'akunAnggarans' => $akunAnggarans,
            'ikus' => $ikus,
            'karyawans' => $karyawans,
            'jenisKegiatanOptions' => JenisKegiatanOption::query()->where('kode_grup', 'jenis_kegiatan')->where('is_active', true)->orderBy('nama')->get(['nama']),
        ]);
    }

    public function index(Request $request)
    {
        $this->rememberPaginationQuery($request, 'rkat');
        $tahunAnggarans = TahunAnggaran::query()
            ->select(['id_tahun', 'tahun_anggaran', 'status_rkat'])
            ->orderBy('tahun_anggaran', 'desc')
            ->get();
        $selectedYear = $request->input('tahun');
        if (!$request->query->has('tahun')) {
            $selectedYear = $tahunAnggarans
                ->first(fn ($tahun) => $tahun->status_rkat !== 'Closed')
                ?->tahun_anggaran;
        }

        $query = RkatHeader::query()
            ->with([
                'unit:id_unit,nama_unit',
                'tahun_obj:id_tahun,tahun_anggaran,status_rkat',
                'rkatDetails:id_rkat_detail,id_header,id_iku,id_ikk,judul_kegiatan,deskripsi_kegiatan,jadwal_pelaksanaan_mulai,jadwal_pelaksanaan_akhir,anggaran',
                'rkatDetails.iku:id_iku,nama_iku',
                'rkatDetails.ikk:id_ikk,nama_ikk',
                'pencairanDanas:id_pencairan,id_header,status_pencairan,nama_pencairan',
                'pencairanDanas.lpj:id_lpj,id_pencairan,status_lpj'
            ])
            ->whereNull('rkat_headers.parent_id');

        // Jika pengguna bukan admin, batasi ke unit sendiri
        // KECUALI jika mencari yang Disetujui_Final (Mode Daftar Ajuan: Semua unit bisa lihat hasil final)
        if (Auth::user()->peran !== 'Admin' && $request->status !== 'Disetujui_Final') {
            $query->where('rkat_headers.id_unit', Auth::user()->id_unit);
        }

        // PENCARIAN & FILTER
        if ($request->filled('search')) {
            $search = $request->search;
            $query->where(function ($q) use ($search) {
                $q->whereHas('rkatDetails', function ($details) use ($search) {
                    $details->where('judul_kegiatan', 'like', "%{$search}%");
                });
            });
        }
        if ($selectedYear !== null && $selectedYear !== '') {
            $query->where('rkat_headers.tahun_anggaran', $selectedYear);
        }
        if ($request->filled('bulan')) {
            $query->whereMonth('rkat_headers.tanggal_pengajuan', $request->bulan);
        }
        if ($request->filled('status')) {
            $query->where('rkat_headers.status_persetujuan', $request->status);
        }
        if ($request->filled('unit_id')) {
            $query->where('rkat_headers.id_unit', $request->unit_id);
        }

        // SORTING
        $sortBy = $request->get('sort_by', 'tanggal_pengajuan');
        $sortDirection = $request->get('sort_direction', 'desc') === 'asc' ? 'asc' : 'desc';

        if ($sortBy === 'unit') {
            $query->join('unit', 'rkat_headers.id_unit', '=', 'unit.id_unit')
                  ->orderBy('unit.nama_unit', $sortDirection)
                  ->select('rkat_headers.*');
        } elseif ($sortBy === 'pelaksanaan') {
            $query->join('rkat_details', 'rkat_headers.id_header', '=', 'rkat_details.id_header')
                  ->orderBy('rkat_details.jadwal_pelaksanaan_mulai', $sortDirection)
                  ->select('rkat_headers.*');
        } else {
            $allowedSorts = ['nomor_dokumen', 'tahun_anggaran', 'status_persetujuan', 'tanggal_pengajuan', 'total_anggaran'];
            if (in_array($sortBy, $allowedSorts)) {
                $query->orderBy("rkat_headers.{$sortBy}", $sortDirection);
            } else {
                $query->orderBy('rkat_headers.tanggal_pengajuan', 'desc');
            }
        }

        $perPage = request()->get('per_page', 15);
        $perPage = $perPage === 'all' ? 10000 : (int) $perPage;

        $rkats = $query->paginate($perPage)->onEachSide(0)->withQueryString();

        $units = Unit::query()->select(['id_unit', 'nama_unit'])->orderBy('nama_unit', 'asc')->get();

        $dynamicSteps = ApprovalPathStep::select('step_name')->distinct()->pluck('step_name')->toArray();
        $statuses = array_values(array_unique(array_merge(['Draft', 'Revisi', 'Disetujui_Final', 'Ditolak'], $dynamicSteps)));

        return Inertia::render('Rkat/Index', [
            'rkats' => $rkats,
            'filters' => array_merge(
                $request->only(['search', 'bulan', 'status', 'unit_id', 'sort_by', 'sort_direction']),
                ['tahun' => $selectedYear ?? '']
            ),
            'tahunAnggarans' => $tahunAnggarans,
            'units' => $units,
            'statuses' => $statuses,
        ]);
    }

    public function store(Request $request)
    {
        Log::debug('[RKAT] Payload Simpan Diterima', $request->all());

        // Cek kembali status tahun anggaran di backend
        $tahun = TahunAnggaran::query()->where('tahun_anggaran', $request->tahun_anggaran)->first();
        if (!$tahun || $tahun->status_rkat === 'Closed') {
            return redirect()->back()->with('error', 'Gagal menyimpan! Periode tahun anggaran ini sudah ditutup.');
        }
        $akhirTahunAnggaran = preg_match('/^\d{4}$/', (string) $request->input('tahun_anggaran'))
            ? $request->input('tahun_anggaran') . '-12-31'
            : '9999-12-31';

        // 1. VALIDASI KINERJA
        $request->validate([
            'iku_id' => ['required', 'integer', 'exists:ikus,id_iku'],
            'ikk_id' => ['required', 'integer', 'exists:ikks,id_ikk'],
            'indikator_kinerja' => ['required', 'array', 'min:1'],
            'indikator_kinerja.*.indikator' => ['required', 'string'],
        ]);

        // 2. VALIDASI RAB
        $request->validate([
            'rincian_anggaran' => ['required', 'array', 'min:1'],
            'rincian_anggaran.*.kode_anggaran' => ['nullable', 'string'],
            'rincian_anggaran.*.kebutuhan' => ['nullable', 'string', 'max:255'],
            'rincian_anggaran.*.vol' => ['required', 'numeric', 'min:1'],
            'rincian_anggaran.*.satuan' => ['nullable', 'string', 'max:50'],
            'rincian_anggaran.*.vol2' => ['nullable', 'numeric', 'min:1'],
            'rincian_anggaran.*.satuan2' => ['nullable', 'string', 'max:50'],
            'rincian_anggaran.*.biaya_satuan' => ['required', 'numeric', 'min:0'],
            'rincian_anggaran.*.jumlah' => ['required', 'numeric', 'min:0'],
        ]);

        // 3. VALIDASI HEADER & DETAIL
        $validatedData = $request->validate([
            'tahun_anggaran' => ['required', 'exists:tahun_anggarans,tahun_anggaran'],
            'id_unit' => ['required', 'exists:unit,id_unit'],
            'kode_akun' => ['required', 'string'],
            'judul_pengajuan' => ['required', 'string', 'max:255'],
            'deskripsi_kegiatan' => ['required', 'string'],
            'latar_belakang' => ['required', 'string'],
            'rasional' => ['required', 'string'],
            'tujuan' => ['required', 'string'],
            'mekanisme' => ['required', 'string'],
            'jadwal_pelaksanaan_mulai' => ['required', 'date_format:Y-m-d', 'after_or_equal:today', 'before_or_equal:' . $akhirTahunAnggaran],
            'jadwal_pelaksanaan_akhir' => ['required', 'date_format:Y-m-d', 'after_or_equal:jadwal_pelaksanaan_mulai', 'before_or_equal:' . $akhirTahunAnggaran],
            'lokasi_pelaksanaan' => ['required', 'string'],
            'jenis_kegiatan' => ['required', 'string', Rule::exists('jenis_kegiatan_options', 'nama')->where('kode_grup', 'jenis_kegiatan')->where('is_active', true)],
            'pjawab' => ['required', 'string'],
            'target' => ['required', 'string'],
            'anggaran' => ['required', 'numeric', 'min:0'],
            'jenis_pencairan' => ['required', 'in:Bank,Tunai'],
            'nama_bank' => ['nullable', 'required_if:jenis_pencairan,Bank', 'string'],
            'nomor_rekening' => ['nullable', 'required_if:jenis_pencairan,Bank', 'string'],
            'atas_nama' => ['nullable', 'required_if:jenis_pencairan,Bank', 'string'],
            'nama_penerima' => ['nullable', 'required_if:jenis_pencairan,Tunai', 'string'],
            'dokumen_links' => ['nullable', 'array', 'max:10'],
            'dokumen_links.*' => ['nullable', 'url', 'regex:/^https:\/\/(drive|docs)\.google\.com\//i', 'max:2048'],
            'dokumen_files' => ['nullable', 'array', 'max:10'],
            'dokumen_files.*' => ['file', 'max:10240', 'mimes:pdf,doc,docx,xls,xlsx,ppt,pptx,jpg,jpeg,png', 'extensions:pdf,doc,docx,xls,xlsx,ppt,pptx,jpg,jpeg,png'],
        ]);

        try {
            DB::beginTransaction();
            $uploadedPaths = [];
            $documents = $this->buildSupportingDocuments($request, [], [], $uploadedPaths);

            // A. SIMPAN HEADER RKAT
            $rkatHeader = RkatHeader::create([
                'tahun_anggaran' => $validatedData['tahun_anggaran'],
                'id_unit' => $validatedData['id_unit'],
                'diajukan_oleh' => Auth::id(),
                'nomor_dokumen' => RkatHeader::generateNomorDokumen($validatedData['tahun_anggaran'], $validatedData['id_unit'], Auth::user()->peran === 'Admin'),
                'status_persetujuan' => 'Draft',
                'tanggal_pengajuan' => now(),
                'total_anggaran' => $validatedData['anggaran'],
            ]);

            // B. SIMPAN DETAIL RKAT
            $rkatDetail = RkatDetail::create([
                'id_header' => $rkatHeader->id_header,
                'judul_kegiatan' => $validatedData['judul_pengajuan'],
                'deskripsi_kegiatan' => $request->input('deskripsi_kegiatan') ?? $validatedData['judul_pengajuan'],
                'id_iku' => $request->input('iku_id'),
                'id_ikk' => $request->input('ikk_id'),

                // Form Isian Lengkap
                'latar_belakang' => $validatedData['latar_belakang'],
                'rasional' => $validatedData['rasional'],
                'tujuan' => $validatedData['tujuan'],
                'mekanisme' => $validatedData['mekanisme'],
                'jadwal_pelaksanaan_mulai' => $validatedData['jadwal_pelaksanaan_mulai'],
                'jadwal_pelaksanaan_akhir' => $validatedData['jadwal_pelaksanaan_akhir'],
                'lokasi_pelaksanaan' => $validatedData['lokasi_pelaksanaan'],
                'jenis_kegiatan' => $validatedData['jenis_kegiatan'],
                'pjawab' => $validatedData['pjawab'],
                'target' => $validatedData['target'],
                'anggaran' => $validatedData['anggaran'],

                // Pencairan
                'jenis_pencairan' => $validatedData['jenis_pencairan'],
                'nama_bank' => $validatedData['nama_bank'] ?? null,
                'nomor_rekening' => $validatedData['nomor_rekening'] ?? null,
                'atas_nama' => $validatedData['atas_nama'] ?? null,
                'nama_penerima' => $validatedData['nama_penerima'] ?? null,
                'dokumen_pendukung' => $documents,
            ]);

            // C. SIMPAN INDIKATOR KEBERHASILAN (Multi-row)
            foreach ($request->input('indikator_kinerja') as $item) {
                IndikatorKeberhasilan::create([
                    'id_rkat_detail' => $rkatDetail->id_rkat_detail,
                    'nama_indikator' => $item['indikator'],

                    // Mapping field Form -> Database (Standardized)
                    'past_capaian'  => $item['past_capaian'] ?? null,
                    'current_target' => $item['current_target'] ?? null,
                    'current_capaian'  => $item['current_capaian'] ?? null,
                    'future_target' => $item['future_target'] ?? null,
                    'future_capaian'  => $item['future_capaian'] ?? null,
                ]);
            }

            // D. SIMPAN RAB
            $totalAnggaran = 0;
            $nonSboIndex = 0;
            foreach ($request->input('rincian_anggaran') as $item) {
                $kodeAnggaran = (isset($item['kode_anggaran']) && $item['kode_anggaran'] === '__OTHER__')
                    ? 'NON-SBO/NS.' . ++$nonSboIndex
                    : ($item['kode_anggaran'] ?? null);
                $volume = (float) $item['vol'];
                $volume2 = isset($item['vol2']) && $item['vol2'] !== '' ? (float) $item['vol2'] : null;
                $hargaSatuan = (float) $item['biaya_satuan'];
                $subtotal = round($volume * ($volume2 ?? 1) * $hargaSatuan, 2);
                $totalAnggaran += $subtotal;
                RkatRabItem::create([
                    'id_rkat_detail' => $rkatDetail->id_rkat_detail,
                    'kode_anggaran' => $kodeAnggaran,
                    'deskripsi_item' => $item['kebutuhan'] ?? '-',
                    'volume' => $volume,
                    'satuan' => $item['satuan'] ?? 'Paket',
                    'volume2' => $volume2,
                    'satuan2' => $item['satuan2'] ?? null,
                    'harga_satuan' => $hargaSatuan,
                    'sub_total' => $subtotal,
                ]);
            }

            RkatHeader::query()->where('id_header', $rkatHeader->id_header)->update(['total_anggaran' => $totalAnggaran]);
            RkatDetail::query()->where('id_rkat_detail', $rkatDetail->id_rkat_detail)->update(['anggaran' => $totalAnggaran]);

            DB::commit();

            return $this->redirectToPaginatedList($request, 'rkat', 'daftar-ajuan.index')->with('success', 'Pengajuan RKAT berhasil disimpan sebagai Draft.');
        } catch (\Exception $e) {
            DB::rollBack();
            foreach ($uploadedPaths ?? [] as $path) Storage::disk('local')->delete($path);
            Log::error('[RKAT] Kesalahan: ' . $e->getMessage());

            return redirect()->back()->with('error', 'Gagal menyimpan RKAT: ' . DatabaseErrorMessage::forUser($e, 'Terjadi kesalahan. Silakan coba lagi atau hubungi administrator.'))->withInput();
        }
    }

    public function show(RkatHeader $rkatHeader)
    {
        $rkatHeader->load([
            'unit.approvalPath.steps',
            'tahun_obj',
            'currentStep',
            'rkatDetails.iku',
            'rkatDetails.ikk',
            'rkatDetails.rabItems',
            'rkatDetails.indikators',
            'logPersetujuans.approver:id_user,nama_lengkap,nik',
            'komentars.user:id_user,nama_lengkap,peran,nik',
        ]);

        // Ambil seluruh riwayat dokumen dalam satu silsilah (lineage)
        // Arsip dibuat dengan parent_id = id_header dokumen live (live doc adalah root).
        // Semua arsip adalah anak dari dokumen live saat ini.
        $liveId = $rkatHeader->id_header;

        // Cari semua arsip yang memiliki parent_id = liveId (versi sebelum revisi terakhir)
        $archives = RkatHeader::query()
            ->where('parent_id', $liveId)
            ->with(['rkatDetails:id_rkat_detail,id_header,judul_kegiatan,anggaran,pjawab'])
            ->select(['id_header', 'uuid', 'nomor_dokumen', 'status_persetujuan', 'total_anggaran', 'created_at', 'parent_id'])
            ->orderBy('created_at', 'asc')
            ->get();

        // Nilai awal diambil dari arsip paling awal (snapshot pertama sebelum revisi pertama)
        // Jika belum pernah direvisi, nilai awal = nilai terkini (tidak ada perubahan)
        $firstArchive = $archives->first();
        $initialTotalAnggaran = $firstArchive
            ? (float)$firstArchive->total_anggaran
            : (float)$rkatHeader->total_anggaran;

        // History menampilkan semua arsip, diurutkan terbaru dulu
        $history = $archives->sortByDesc('created_at')->values();

        $user = Auth::user();
        $currentStep = $rkatHeader->currentStep;
        $canApprove = false;
        if ($currentStep && ($user->isAdmin() || $rkatHeader->tahun_obj?->status_rkat === 'Approved')) {
            if ($user->isAdmin()) {
                $canApprove = true;
            } else {
                $effectiveRoles = $user->getEffectiveRoles();
                $canApprove = match ($currentStep->approver_type) {
                    'role' => in_array($currentStep->role_name, $effectiveRoles),
                    'unit' => $user->canApproveUnit() && (int) $currentStep->unit_id === (int) $user->id_unit,
                    'self_unit_head' => $user->isUnitHead() && (int) $rkatHeader->id_unit === (int) $user->id_unit,
                    'parent_unit' => $user->isUnitHead() && (int) $rkatHeader->unit?->parent_id === (int) $user->id_unit,
                    default => false,
                };
            }
        }

        return Inertia::render('Rkat/Show', [
            'rkat' => $rkatHeader,
            'history' => $history,
            'initialTotalAnggaran' => $initialTotalAnggaran,
            'komentars' => $rkatHeader->komentars,
            'canApprove' => $canApprove,
        ]);
    }

    public function downloadDocument(RkatHeader $rkatHeader, int $index)
    {
        $detail = $rkatHeader->rkatDetails()->firstOrFail();
        $document = $detail->dokumen_pendukung[$index] ?? null;

        abort_unless(is_array($document) && ($document['type'] ?? null) === 'file' && !empty($document['path']), 404);

        $user = Auth::user();
        abort_unless($user->isAdmin() || $user->isApprover() || (int) $user->id_user === (int) $rkatHeader->diajukan_oleh || (int) $user->id_unit === (int) $rkatHeader->id_unit, 403);

        /** @var \Illuminate\Filesystem\FilesystemAdapter $disk */
        $disk = Storage::disk('local');
        abort_unless($disk->exists($document['path']), 404);

        return $disk->download($document['path'], $document['name'] ?? basename($document['path']));
    }

    private function hasSupportingDocuments(Request $request): bool
    {
        $hasLinks = collect($request->input('dokumen_links', []))->contains(fn ($link) => is_string($link) && trim($link) !== '');
        $hasFiles = count($request->file('dokumen_files', [])) > 0;
        $hasExisting = count($request->input('existing_dokumen_indices', [])) > 0;

        return $hasLinks || $hasFiles || $hasExisting;
    }

    private function buildSupportingDocuments(Request $request, array $existingDocuments = [], array $existingIndices = [], array &$uploadedPaths = []): array
    {
        $documents = [];
        foreach ($existingIndices as $index) {
            if (array_key_exists((int) $index, $existingDocuments)) {
                $documents[] = $existingDocuments[(int) $index];
            }
        }

        foreach ($request->input('dokumen_links', []) as $link) {
            if (is_string($link) && trim($link) !== '') {
                $documents[] = ['type' => 'link', 'name' => 'Google Drive', 'url' => trim($link)];
            }
        }

        foreach ($request->file('dokumen_files', []) as $file) {
            if (!$file) continue;
            $path = $file->store('rkat-documents', 'local');
            if (!$path) throw new \RuntimeException('Berkas dokumen pendukung gagal disimpan.');
            $uploadedPaths[] = $path;
            $documents[] = ['type' => 'file', 'name' => $file->getClientOriginalName(), 'path' => $path];
        }

        return $documents;
    }

    /**
     * MENGIRIM / MENGAJUKAN RKAT DARI DRAFT KE APPROVAL
     */
    public function submit(Request $request, RkatHeader $rkatHeader)
    {
        $rkatHeader->load('tahun_obj');

        // Cek status Tahun Anggaran
        if (!in_array($rkatHeader->tahun_obj->status_rkat, ['Submission', 'Approved'])) {
            return redirect()->back()->with('error', 'Pengajuan hanya dapat dilakukan pada periode Pengajuan atau Review.');
        }

        if (!in_array($rkatHeader->status_persetujuan, ['Draft', 'Revisi'])) {
            return redirect()->back()->with('error', 'Hanya dokumen Draft atau Revisi yang dapat diajukan.');
        }

        try {
            $rkatHeader->load('unit.approvalPath.steps');
            $approvalPath = $rkatHeader->unit->approvalPath;
            if (!$approvalPath || $approvalPath->steps->isEmpty()) {
                return redirect()->back()->with('error', 'Unit tidak memiliki alur persetujuan. Silakan hubungi admin.');
            }

            $firstStep = null;
            foreach ($approvalPath->steps->sortBy('order') as $step) {
                if ($step->approver_type === 'parent_unit' && !$rkatHeader->unit->requiresParentApproval()) continue;
                $firstStep = $step;
                break;
            }

            if (!$firstStep) {
                return redirect()->back()->with('error', 'Alur persetujuan tidak valid.');
            }

            RkatHeader::query()->where('id_header', $rkatHeader->id_header)->update([
                'status_persetujuan' => $firstStep->step_name, // Map step name to status
                'current_step_id' => $firstStep->id,
                'tanggal_pengajuan' => now(),
                'approval_dates' => null,
            ]);

            Log::info('[RKAT] Dokumen Berhasil Diajukan', ['id' => $rkatHeader->id_header, 'status' => $firstStep->step_name]);

            return $this->redirectToPaginatedList($request, 'rkat', 'daftar-ajuan.index')->with('success', 'RKAT berhasil diajukan dan sedang menunggu persetujuan Kepala Unit.');
        } catch (\Exception $e) {
            Log::error('[RKAT] Gagal Submit: ' . $e->getMessage());
            return redirect()->back()->with('error', 'Gagal mengajukan RKAT: ' . DatabaseErrorMessage::forUser($e, 'Terjadi kesalahan. Silakan coba lagi atau hubungi administrator.'));
        }
    }

    public function edit(Request $request, RkatHeader $rkatHeader)
    {
        $rkatHeader->load('tahun_obj');
        $taStatus = $rkatHeader->tahun_obj->status_rkat;

        // Aturan Edit:
        // 1. Dokumen harus Draft atau Revisi
        // 2. Jika TA status Drafting/Submission, boleh edit Draft/Revisi.
        // 3. Jika TA status Approved, hanya boleh edit jika status dokumen adalah Revisi.
        // 4. Jika TA status Closed, tidak boleh edit sama sekali.

        $canEdit = false;
        if ($taStatus === 'Drafting' || $taStatus === 'Submission') {
            if (in_array($rkatHeader->status_persetujuan, ['Draft', 'Revisi'])) {
                $canEdit = true;
            }
        } elseif ($taStatus === 'Approved') {
            if ($rkatHeader->status_persetujuan === 'Revisi') {
                $canEdit = true;
            }
        }

        if (!$canEdit) {
            return $this->redirectToPaginatedList($request, 'rkat', 'daftar-ajuan.index')->with('error', 'Dokumen ini tidak dapat diubah pada tahap ini.');
        }

        $rkatHeader->load([
            'rkatDetails.iku',
            'rkatDetails.ikk',
            'rkatDetails.rabItems',
            'rkatDetails.indikators',
        ]);

        $tahunAnggarans = TahunAnggaran::query()
            ->select(['id_tahun', 'tahun_anggaran', 'status_rkat', 'indikator_labels'])
            ->where('status_rkat', '!=', 'Closed')
            ->orderBy('tahun_anggaran', 'desc')
            ->get();

        $units = Unit::query()->select(['id_unit', 'kode_unit', 'nama_unit'])->orderBy('kode_unit', 'asc')->get();
        $akunAnggarans = RincianAnggaran::query()->select(['kode_anggaran', 'nama_anggaran', 'nominal', 'satuan'])->orderBy('kode_anggaran', 'asc')->get();
        $ikus = Iku::query()->select(['id_iku', 'nama_iku', 'tahun_anggaran'])->with(['ikks:id_ikk,id_iku,nama_ikk'])->orderBy('id_iku', 'asc')->get();
        $karyawans = Karyawan::query()
            ->where('is_aktif', true)
            ->orderBy('nama', 'asc')
            ->get(['id_karyawan', 'nik', 'nama', 'jabatan', 'id_unit']);

        return Inertia::render('Rkat/Edit', [
            'rkat' => $rkatHeader,
            'tahunAnggarans' => $tahunAnggarans,
            'units' => $units,
            'akunAnggarans' => $akunAnggarans,
            'ikus' => $ikus,
            'karyawans' => $karyawans,
            'jenisKegiatanOptions' => JenisKegiatanOption::query()
                ->where('kode_grup', 'jenis_kegiatan')
                ->where(function ($query) use ($rkatHeader) {
                    $query->where('is_active', true)
                        ->orWhere('nama', $rkatHeader->rkatDetails->first()?->jenis_kegiatan);
                })
                ->orderBy('nama')
                ->get(['nama']),
        ]);
    }

    public function update(Request $request, RkatHeader $rkatHeader)
    {
        $rkatHeader->load('tahun_obj');
        $taStatus = $rkatHeader->tahun_obj->status_rkat;

        $canUpdate = false;
        if ($taStatus === 'Drafting' || $taStatus === 'Submission') {
            if (in_array($rkatHeader->status_persetujuan, ['Draft', 'Revisi'])) {
                $canUpdate = true;
            }
        } elseif ($taStatus === 'Approved') {
            if ($rkatHeader->status_persetujuan === 'Revisi') {
                $canUpdate = true;
            }
        }

        if (!$canUpdate) {
            return $this->redirectToPaginatedList($request, 'rkat', 'daftar-ajuan.index')->with('error', 'Dokumen tidak dapat diubah.');
        }

        $akhirTahunAnggaran = preg_match('/^\d{4}$/', (string) $request->input('tahun_anggaran'))
            ? $request->input('tahun_anggaran') . '-12-31'
            : '9999-12-31';
        $rkatDetailId = $rkatHeader->rkatDetails()->value('id_rkat_detail');

        $request->validate([
            'iku_id' => ['required', 'integer', 'exists:ikus,id_iku'],
            'ikk_id' => ['required', 'integer', 'exists:ikks,id_ikk'],
            'indikator_kinerja' => ['required', 'array', 'min:1'],
            'indikator_kinerja.*.indikator' => ['required', 'string'],
            'rincian_anggaran' => ['required', 'array', 'min:1'],
            'rincian_anggaran.*.rab_item_id' => ['nullable', 'integer', 'distinct', Rule::exists('rkat_rab_items', 'id')->where('id_rkat_detail', $rkatDetailId)],
            'rincian_anggaran.*.kode_anggaran' => ['nullable', 'string'],
            'rincian_anggaran.*.kebutuhan' => ['nullable', 'string', 'max:255'],
            'rincian_anggaran.*.vol' => ['required', 'numeric', 'min:1'],
            'rincian_anggaran.*.satuan' => ['nullable', 'string', 'max:50'],
            'rincian_anggaran.*.vol2' => ['nullable', 'numeric', 'min:1'],
            'rincian_anggaran.*.satuan2' => ['nullable', 'string', 'max:50'],
            'rincian_anggaran.*.biaya_satuan' => ['required', 'numeric', 'min:0'],
            'rincian_anggaran.*.jumlah' => ['required', 'numeric', 'min:0'],
            'tahun_anggaran' => ['required', 'exists:tahun_anggarans,tahun_anggaran'],
            'id_unit' => ['required', 'exists:unit,id_unit'],
            'judul_pengajuan' => ['required', 'string', 'max:255'],
            'deskripsi_kegiatan' => ['required', 'string'],
            'latar_belakang' => ['required', 'string'],
            'rasional' => ['required', 'string'],
            'tujuan' => ['required', 'string'],
            'mekanisme' => ['required', 'string'],
            'jadwal_pelaksanaan_mulai' => ['required', 'date_format:Y-m-d', 'before_or_equal:' . $akhirTahunAnggaran],
            'jadwal_pelaksanaan_akhir' => ['required', 'date_format:Y-m-d', 'after_or_equal:jadwal_pelaksanaan_mulai', 'before_or_equal:' . $akhirTahunAnggaran],
            'lokasi_pelaksanaan' => ['required', 'string'],
            'jenis_kegiatan' => ['required', 'string', Rule::exists('jenis_kegiatan_options', 'nama')->where('kode_grup', 'jenis_kegiatan')],
            'pjawab' => ['required', 'string'],
            'target' => ['required', 'string'],
            'anggaran' => ['required', 'numeric', 'min:0'],
            'jenis_pencairan' => ['required', 'in:Bank,Tunai'],
            'nama_bank' => ['nullable', 'required_if:jenis_pencairan,Bank', 'string'],
            'nomor_rekening' => ['nullable', 'required_if:jenis_pencairan,Bank', 'string'],
            'atas_nama' => ['nullable', 'required_if:jenis_pencairan,Bank', 'string'],
            'nama_penerima' => ['nullable', 'required_if:jenis_pencairan,Tunai', 'string'],
            'existing_dokumen_indices' => ['nullable', 'array'],
            'existing_dokumen_indices.*' => ['integer', 'min:0'],
            'dokumen_links' => ['nullable', 'array', 'max:10'],
            'dokumen_links.*' => ['nullable', 'url', 'regex:/^https:\/\/(drive|docs)\.google\.com\//i', 'max:2048'],
            'dokumen_files' => ['nullable', 'array', 'max:10'],
            'dokumen_files.*' => ['file', 'max:10240', 'mimes:pdf,doc,docx,xls,xlsx,ppt,pptx,jpg,jpeg,png', 'extensions:pdf,doc,docx,xls,xlsx,ppt,pptx,jpg,jpeg,png'],
        ]);

        $currentDocuments = $rkatHeader->rkatDetails()->first()?->dokumen_pendukung ?? [];
        try {
            DB::beginTransaction();
            $uploadedPaths = [];

            // LOGIKA REVISI: Simpan versi lama jika status saat ini adalah Revisi
            if ($rkatHeader->status_persetujuan === 'Revisi') {
                // 1. Kloning Header (Versi Archive)
                $archiveHeader = $rkatHeader->replicate(['uuid']);
                $archiveHeader->nomor_dokumen = $rkatHeader->nomor_dokumen . '-REV-' . now()->format('YmdHis');
                $archiveHeader->status_persetujuan = 'Revisi'; // Tetap catat sbg revisi
                $archiveHeader->parent_id = $rkatHeader->id_header;
                $archiveHeader->save();

                // 2. Kloning Detail & Items
                $oldDetail = $rkatHeader->rkatDetails()->first();
                if ($oldDetail) {
                    $archiveDetail = $oldDetail->replicate(['uuid']);
                    $archiveDetail->id_header = $archiveHeader->id_header;
                    $archiveDetail->save();

                    // Kloning Indikator
                    foreach ($oldDetail->indikators as $ind) {
                        $newInd = $ind->replicate(['uuid']);
                        $newInd->id_rkat_detail = $archiveDetail->id_rkat_detail;
                        $newInd->save();
                    }

                    // Kloning RAB
                    foreach ($oldDetail->rabItems as $rab) {
                        $newRab = $rab->replicate(['uuid']);
                        $newRab->id_rkat_detail = $archiveDetail->id_rkat_detail;
                        $newRab->save();
                    }
                }

                // 3. Kloning Log Persetujuan (Catatan Revisi) ke arsip
                foreach ($rkatHeader->logPersetujuans as $log) {
                    $newLog = $log->replicate(['uuid']);
                    $newLog->id_header = $archiveHeader->id_header;
                    $newLog->save();
                }
            }

            if ($rkatHeader->tahun_anggaran != $request->tahun_anggaran || $rkatHeader->id_unit != $request->id_unit) {
                $rkatHeader->nomor_dokumen = RkatHeader::generateNomorDokumen($request->tahun_anggaran, $request->id_unit);
            }

            $totalAnggaran = collect($request->input('rincian_anggaran'))->sum(function ($item) {
                $volume = (float) $item['vol'];
                $volume2 = isset($item['vol2']) && $item['vol2'] !== '' ? (float) $item['vol2'] : 1;
                return round($volume * $volume2 * (float) $item['biaya_satuan'], 2);
            });

            RkatHeader::query()->where('id_header', $rkatHeader->id_header)->update([
                'tahun_anggaran' => $request->tahun_anggaran,
                'id_unit' => $request->id_unit,
                'total_anggaran' => $totalAnggaran,
            ]);

            $rkatDetail = $rkatHeader->rkatDetails()->first();
            $documents = $this->buildSupportingDocuments(
                $request,
                $currentDocuments,
                $request->input('existing_dokumen_indices', []),
                $uploadedPaths
            );
            RkatDetail::query()->where('id_rkat_detail', $rkatDetail->id_rkat_detail)->update([
                'judul_kegiatan' => $request->judul_pengajuan,
                'deskripsi_kegiatan' => $request->deskripsi_kegiatan,
                'id_iku' => $request->iku_id,
                'id_ikk' => $request->ikk_id,
                'latar_belakang' => $request->latar_belakang,
                'rasional' => $request->rasional,
                'tujuan' => $request->tujuan,
                'mekanisme' => $request->mekanisme,
                'jadwal_pelaksanaan_mulai' => $request->jadwal_pelaksanaan_mulai,
                'jadwal_pelaksanaan_akhir' => $request->jadwal_pelaksanaan_akhir,
                'lokasi_pelaksanaan' => $request->lokasi_pelaksanaan,
                'jenis_kegiatan' => $request->jenis_kegiatan,
                'pjawab' => $request->pjawab,
                'target' => $request->target,
                'anggaran' => $totalAnggaran,
                'jenis_pencairan' => $request->jenis_pencairan,
                'nama_bank' => $request->nama_bank,
                'nomor_rekening' => $request->nomor_rekening,
                'atas_nama' => $request->atas_nama,
                'nama_penerima' => $request->nama_penerima,
                'dokumen_pendukung' => $documents,
            ]);

            $rkatDetail->indikators()->delete();
            foreach ($request->input('indikator_kinerja') as $item) {
                IndikatorKeberhasilan::create([
                    'id_rkat_detail' => $rkatDetail->id_rkat_detail,
                    'nama_indikator' => $item['indikator'],
                    'past_capaian'  => $item['past_capaian'] ?? null,
                    'current_target' => $item['current_target'] ?? null,
                    'current_capaian'  => $item['current_capaian'] ?? null,
                    'future_target' => $item['future_target'] ?? null,
                    'future_capaian'  => $item['future_capaian'] ?? null,
                ]);
            }

            $rabItemIdsToKeep = [];
            $nonSboIndex = 0;
            foreach ($request->input('rincian_anggaran') as $item) {
                $kodeAnggaran = (isset($item['kode_anggaran']) && $item['kode_anggaran'] === '__OTHER__')
                    ? 'NON-SBO/NS.' . ++$nonSboIndex
                    : ($item['kode_anggaran'] ?? null);
                $volume = (float) $item['vol'];
                $volume2 = isset($item['vol2']) && $item['vol2'] !== '' ? (float) $item['vol2'] : null;
                $hargaSatuan = (float) $item['biaya_satuan'];
                $rabAttributes = [
                    'kode_anggaran' => $kodeAnggaran,
                    'deskripsi_item' => $item['kebutuhan'] ?? '-',
                    'volume' => $volume,
                    'satuan' => $item['satuan'] ?? '-',
                    'volume2' => $volume2,
                    'satuan2' => $item['satuan2'] ?? null,
                    'harga_satuan' => $hargaSatuan,
                    'sub_total' => round($volume * ($volume2 ?? 1) * $hargaSatuan, 2),
                ];

                if (!empty($item['rab_item_id'])) {
                    $rabItem = $rkatDetail->rabItems()->whereKey($item['rab_item_id'])->firstOrFail();
                    $rabItem->update($rabAttributes);
                } else {
                    $rabItem = $rkatDetail->rabItems()->create($rabAttributes);
                }
                $rabItemIdsToKeep[] = $rabItem->getKey();
            }
            $rkatDetail->rabItems()->whereNotIn('id', $rabItemIdsToKeep)->delete();

            DB::commit();

            return $this->redirectToPaginatedList($request, 'rkat', 'daftar-ajuan.index')->with('success', 'Perubahan RKAT berhasil disimpan.');
        } catch (\Exception $e) {
            DB::rollBack();
            foreach ($uploadedPaths ?? [] as $path) Storage::disk('local')->delete($path);
            Log::error('[RKAT] Gagal Update: ' . $e->getMessage());
            $message = 'Gagal memperbarui RKAT: ' . DatabaseErrorMessage::forUser($e, 'Terjadi kesalahan. Silakan coba lagi atau hubungi administrator.');
            return redirect()->back()->with('error', $message)->withInput();
        }
    }
    public function destroy(RkatHeader $rkatHeader)
    {
        $user = Auth::user();
        abort_unless($user->isAdmin() || (int) $user->id_unit === (int) $rkatHeader->id_unit, 403);
        abort_unless($rkatHeader->status_persetujuan === 'Draft', 403, 'Hanya dokumen Draft yang dapat dihapus.');

        $headerIds = [(int) $rkatHeader->id_header];
        $pendingHeaderIds = $headerIds;
        while ($pendingHeaderIds) {
            $childIds = RkatHeader::query()
                ->whereIn('parent_id', $pendingHeaderIds)
                ->pluck('id_header')
                ->map(fn ($id) => (int) $id)
                ->all();
            $headerIds = array_merge($headerIds, $childIds);
            $pendingHeaderIds = $childIds;
        }

        $documents = RkatDetail::query()
            ->whereIn('id_header', $headerIds)
            ->get(['dokumen_pendukung'])
            ->flatMap(fn (RkatDetail $detail) => $detail->dokumen_pendukung ?? []);

        DB::transaction(fn () => $rkatHeader->delete());

        foreach ($documents as $document) {
            if (is_array($document) && ($document['type'] ?? null) === 'file' && !empty($document['path'])) {
                Storage::disk('local')->delete($document['path']);
            }
        }

        return $this->redirectToPaginatedList(request(), 'rkat', 'daftar-ajuan.index')
            ->with('success', 'Draft RKAT berhasil dihapus.');
    }

    public function exportPdf(RkatHeader $rkatHeader)
    {
        $stage = 'initialize';
        $reference = (string) \Illuminate\Support\Str::uuid();

        try {
            ini_set('memory_limit', '512M');

            $stage = 'load_data';
            $rkatHeader->load([
                'unit',
                'user',
                'rkatDetails.iku',
                'rkatDetails.ikk',
                'rkatDetails.rabItems',
                'rkatDetails.indikators',
                'logPersetujuans.approver',
            ]);

            $stage = 'render_pdf';
            $pdf = Pdf::loadView('pdf.rkat', ['rkat' => $rkatHeader]);
            $pdf->setPaper('a4', 'portrait');

            $stage = 'download_pdf';
            return $pdf->download('RKAT_' . str_replace(['/', '\\'], '-', $rkatHeader->nomor_dokumen) . '.pdf');
        } catch (\Throwable $e) {
            Log::error('[RKAT PDF Export] Export failed', [
                'reference' => $reference,
                'stage' => $stage,
                'rkat_uuid' => $rkatHeader->uuid,
                'rkat_id' => $rkatHeader->id_header,
                'user_id' => Auth::id(),
                'exception' => $e,
            ]);

            return response()->view('pdf.export-error', [
                'documentType' => 'RKAT',
                'stage' => $stage,
                'stageLabel' => ['load_data' => 'Memuat data dokumen', 'render_pdf' => 'Menyusun PDF', 'download_pdf' => 'Mengirim file PDF'][$stage] ?? 'Memproses export',
                'reference' => $reference,
            ], 500);
        }
    }

    public function storeKomentar(Request $request, RkatHeader $rkatHeader)
    {
        $request->validate([
            'pesan' => 'required|string|max:2000',
        ]);

        RkatKomentar::create([
            'id_header' => $rkatHeader->id_header,
            'id_user' => Auth::id(),
            'pesan' => $request->pesan,
        ]);

        return redirect()->back()->with('success', 'Catatan / tanggapan revisi berhasil dikirim.');
    }
}
