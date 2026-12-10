<?php

namespace App\Http\Controllers;

use App\Models\RincianAnggaran;
use App\Http\Controllers\Concerns\PreservesPagination;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Illuminate\Support\Facades\Redirect;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rule;

class RincianAnggaranController extends Controller
{
    use PreservesPagination;

    public function index(Request $request)
    {
        $this->rememberPaginationQuery($request, 'sbo');
        Log::debug('[RincianAnggaran] Halaman Index.');
        
        $query = RincianAnggaran::query();

        if ($request->filled('search')) {
            $search = $request->search;
            $query->where(function ($q) use ($search) {
                $q->where('kode_anggaran', 'like', "%{$search}%")
                  ->orWhere('nama_anggaran', 'like', "%{$search}%")
                  ->orWhere('kelompok_anggaran', 'like', "%{$search}%");
            });
        }

        if ($request->filled('kelompok')) {
            $query->where('kode_anggaran', 'like', $request->kelompok . '.%')
                ->orWhere('kode_anggaran', 'like', $request->kelompok . '%');
        }

        $perPage = request()->get('per_page', 15);
        $perPage = $perPage === 'all' ? 10000 : (int) $perPage;

        $sortBy = $request->input('sort_by', 'kode_anggaran');
        $sortDirection = $request->input('sort_direction', 'asc');

        if (in_array($sortBy, ['kode_anggaran', 'nama_anggaran', 'kelompok_anggaran', 'nominal', 'satuan'])) {
            $query->orderBy($sortBy, $sortDirection);
        } else {
            $query->orderBy('kode_anggaran', 'asc');
        }

        $items = $query->select(['uuid', 'kode_anggaran', 'nama_anggaran', 'kelompok_anggaran', 'nominal', 'satuan'])
            ->paginate($perPage)->onEachSide(0)
            ->withQueryString();

        // Permintaan pagination dari UI SBO dapat mengambil data saja tanpa
        // merender ulang halaman Inertia atau mengubah URL browser.
        if ($request->expectsJson()) {
            return response()->json($items);
        }

        // Mengambil huruf pertama unik dari kode_anggaran sebagai kelompok filter
        $kelompoks = RincianAnggaran::query()
            ->whereNotNull('kode_anggaran', 'and')
            ->where('kode_anggaran', '!=', '')
            ->selectRaw('UPPER(SUBSTRING(kode_anggaran, 1, 1)) as kelompok')
            ->distinct()
            ->orderBy('kelompok', 'asc')
            ->pluck('kelompok');

        return Inertia::render('Admin/Sbo/Index', [
            'items' => $items,
            'filters' => $request->only(['search', 'kelompok', 'per_page', 'sort_by', 'sort_direction']),
            'kelompoks' => $kelompoks,
        ]);
    }

    // Modal handles create
    public function store(Request $request)
    {
        Log::debug('[RincianAnggaran] Payload Simpan', $request->all());
        
        $validated = $request->validate([
            'kode_anggaran' => 'required|string|max:20|unique:rincian_anggarans,kode_anggaran',
            'nama_anggaran' => 'required|string|max:150',
            'satuan' => 'nullable|string|max:50',
            'nominal' => 'nullable|numeric|min:0',
            'kelompok_anggaran' => 'nullable|string|max:50',
        ]);

        RincianAnggaran::create($validated);
        Log::info('[RincianAnggaran] Dibuat: ' . $validated['kode_anggaran']);

        return $this->redirectToPaginatedList($request, 'sbo', 'sbo.index')->with('success', 'SBO berhasil ditambahkan.');
    }

    // Modal handles edit
    public function update(Request $request, RincianAnggaran $rincian)
    {
        Log::debug('[RincianAnggaran] Payload Pembaruan', $request->all());
        
        $validated = $request->validate([
            'nama_anggaran' => 'required|string|max:150',
            'kelompok_anggaran' => 'nullable|string|max:50',
            'satuan' => 'nullable|string|max:50',
            'nominal' => 'nullable|numeric|min:0',
        ]);

        RincianAnggaran::query()
            ->where('kode_anggaran', $rincian->kode_anggaran)
            ->update($validated);
            
        Log::info('[RincianAnggaran] Diperbarui: ' . $rincian->kode_anggaran);

        return $this->redirectToPaginatedList($request, 'sbo', 'sbo.index')->with('success', 'SBO berhasil diperbarui.');
    }

    public function destroy(Request $request, RincianAnggaran $rincian)
    {
        Log::warning('[RincianAnggaran] Menghapus: ' . $rincian->kode_anggaran);
        try {
            RincianAnggaran::destroy($rincian->kode_anggaran);
            return $this->redirectToPaginatedList($request, 'sbo', 'sbo.index')->with('success', 'SBO berhasil dihapus.');
        } catch (\Exception $e) {
            Log::error('[RincianAnggaran] Kesalahan Hapus: ' . $e->getMessage());
            return $this->redirectToPaginatedList($request, 'sbo', 'sbo.index')->with('error', 'Gagal menghapus SBO.');
        }
    }
}
