import React, { useState } from 'react';
import { Link, router, Head } from '@inertiajs/react';
import CustomSelect from '@/Components/CustomSelect';
import { Plus, Search, Edit2, Trash2, ArrowUp, ArrowDown, ArrowUpDown, X } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/Components/ui/tooltip';
import { toast } from 'sonner';
import { usePermission } from '@/hooks/usePermission';
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout';
import ActionButton, { ActionGroup } from '@/Components/ActionButton';
import { useResizableTable } from '@/hooks/useResizableTable';

export default function Index({ auth, units = [], users = [], allUnits = [], approvalPaths = [], flash = {}, filters = {} }) {
    const { isAdmin } = usePermission();
    const { tableRef } = useResizableTable('admin_units');
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedTipe, setSelectedTipe] = useState('');
    const [selectedParent, setSelectedParent] = useState('');
    const [selectedPath, setSelectedPath] = useState('');
    const [sortBy, setSortBy] = useState(filters?.sort_by || 'nama_unit');
    const [sortDirection, setSortDirection] = useState(filters?.sort_direction || 'asc');
    const [currentPage, setCurrentPage] = useState(1);
    const [perPage, setPerPage] = useState(15);

    const applyFilters = (sb = sortBy, sd = sortDirection) => {
        router.get(
            route('unit.index'),
            { sort_by: sb, sort_direction: sd },
            { only: ['units'], preserveState: true, preserveUrl: true, preserveScroll: true, replace: true }
        );
    };

    const handleSort = (field) => {
        const newDirection = (sortBy === field && sortDirection === 'asc') ? 'desc' : 'asc';
        setSortBy(field);
        setSortDirection(newDirection);
        setCurrentPage(1);
        applyFilters(field, newDirection);
    };

    // Extract unique filter values
    const uniqueTipes = [...new Set(units.map(u => u.tipe_unit).filter(Boolean))].sort();
    const tipeOptions = [
        { value: '', label: 'Semua Tipe Unit' },
        ...uniqueTipes.map(t => ({ value: t, label: t }))
    ];

    const uniquePaths = [...new Map(units.map(u => [u.approval_path_id, u.approval_path])).values()].filter(Boolean);
    const pathOptions = [
        { value: '', label: 'Semua Alur Persetujuan' },
        ...uniquePaths.map(p => ({ value: p.id, label: p.name }))
    ];
    
    // Parent unit mapping
    const uniqueParentIds = [...new Set(units.map(u => u.parent_id).filter(Boolean))];
    const parentOptions = [
        { value: '', label: 'Semua Unit Induk' },
        ...uniqueParentIds.map(id => {
            const p = units.find(u => u.id_unit === id);
            return { value: id, label: p ? p.nama_unit : `ID: ${id}` };
        }).sort((a, b) => a.label.localeCompare(b.label))
    ];

    // Filter and sort units
    const filteredUnits = units.filter(unit => {
        const q = searchTerm.toLowerCase();
        const matchesSearch = unit.nama_unit?.toLowerCase().includes(q) ||
            unit.kode_unit?.toLowerCase().includes(q) ||
            unit.tipe_unit?.toLowerCase().includes(q);
            
        const matchesTipe = selectedTipe === '' || unit.tipe_unit === selectedTipe;
        const matchesParent = selectedParent === '' || String(unit.parent_id) === String(selectedParent);
        const matchesPath = selectedPath === '' || String(unit.approval_path_id) === String(selectedPath);
        
        return matchesSearch && matchesTipe && matchesParent && matchesPath;
    });
    const pageCount = Math.max(1, Math.ceil(filteredUnits.length / perPage));
    const visibleUnits = filteredUnits.slice((currentPage - 1) * perPage, currentPage * perPage);

    const handleDelete = (id) => {
        toast.warning("Konfirmasi Hapus", {
            description: "Apakah Anda yakin ingin menghapus unit kerja ini?",
            action: {
                label: "Ya, Hapus",
                onClick: () => {
                    const toastId = toast.loading("Sedang menghapus...");
                    router.delete(route('unit.destroy', id), {
                        onSuccess: () => toast.success("Berhasil Dihapus", { id: toastId, description: "Unit kerja berhasil dihapus." }),
                        onError: () => toast.error("Gagal Menghapus", { id: toastId, description: "Terdapat kesalahan saat menghapus data." })
                    });
                }
            },
            cancel: {
                label: "Batal",
            }
        });
    };

    return (
        <AuthenticatedLayout
            user={auth?.user}
            header={<h2 className="font-semibold text-xl text-gray-800 dark:text-gray-200 leading-tight">Data Unit Kerja</h2>}
        >
            <Head title="Data Unit Kerja" />

            <div className="py-8">
                <div className="w-full max-w-none px-2 sm:px-6 lg:px-8">
                    
                    <div className="flex justify-between items-center mb-6">
                        <h1 className="text-3xl font-bold text-gray-900 dark:text-white">
                            Data Unit Kerja
                        </h1>
                    </div>

                    <div className="bg-white dark:bg-gray-800 shadow rounded-lg p-6 border-l-4 border-yellow-500 mb-6 space-y-4">
                        
                        {/* Baris 1: Search Box & Tombol Action */}
                        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 w-full">
                            {/* Search */}
                            <div className="relative w-full sm:flex-1 max-w-2xl">
                                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                    <Search className="w-5 h-5 text-gray-400" />
                                </div>
                                <input 
                                    type="text" 
                                    placeholder="Cari unit atau kode..." 
                                    value={searchTerm} 
                                    onChange={e => { setSearchTerm(e.target.value); setCurrentPage(1); }}
                                    className="pl-10 pr-11 h-11 block w-full bg-gray-50 border-gray-200 rounded-lg focus:border-yellow-500 focus:bg-white focus:ring-4 focus:ring-yellow-500/10 text-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400 transition-all"
                                />
                                {searchTerm && <button type="button" onClick={() => setSearchTerm('')} aria-label="Reset pencarian" title="Reset pencarian" className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-white"><X size={18} /></button>}
                            </div>
                            
                            {/* Tombol Action */}
                            {isAdmin() && (
                                <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
                                    <Link 
                                        href={route('unit.create')} 
                                        className="h-11 flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2 bg-yellow-500 hover:bg-yellow-600 text-white rounded-lg text-sm font-bold transition whitespace-nowrap shadow-md"
                                    >
                                        <Plus size={18} /> Tambah Unit
                                    </Link>
                                </div>
                            )}
                        </div>

                        {/* Baris 2: Filters Grid */}
                        <div className="pt-4 border-t border-gray-100 dark:border-gray-700">
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                <div>
                                    <CustomSelect
                                        value={selectedTipe}
                                        onChange={(e) => { setSelectedTipe(e.target.value); setCurrentPage(1); }}
                                        options={tipeOptions}
                                        placeholder="Pilih Tipe Unit"
                                        className="h-11 w-full text-sm"
                                    />
                                </div>

                                <div>
                                    <CustomSelect
                                        value={selectedParent}
                                        onChange={(e) => { setSelectedParent(e.target.value); setCurrentPage(1); }}
                                        options={parentOptions}
                                        placeholder="Pilih Unit Induk"
                                        className="h-11 w-full text-sm"
                                    />
                                </div>

                                <div>
                                    <CustomSelect
                                        value={selectedPath}
                                        onChange={(e) => { setSelectedPath(e.target.value); setCurrentPage(1); }}
                                        options={pathOptions}
                                        placeholder="Pilih Alur Approval" 
                                        className="h-11 w-full text-sm"
                                    />
                                </div>
                            </div>
                        </div>
                        
                        {/* Record Count */}
                        <div className="mb-4 text-sm text-gray-500 dark:text-gray-400">
                            Menampilkan <span className="font-semibold text-gray-900 dark:text-white">{filteredUnits.length}</span> data unit kerja
                        </div>

                        {/* Table */}
                        <div className="overflow-x-auto rounded-lg border border-gray-300 dark:border-gray-700">
                            <table ref={tableRef} className="min-w-[480px] w-full text-sm text-left text-gray-600 dark:text-gray-400 border-collapse">
                                <thead className="bg-gray-50 dark:bg-gray-700 text-gray-800 dark:text-gray-200">
                                    <tr>
                                        <th className="w-[110px] min-w-[110px] px-3 py-3 border-b border-gray-300 dark:border-gray-600 font-medium select-none">
                                            <button
                                                type="button"
                                                onClick={() => handleSort('kode_unit')}
                                                className="inline-flex items-center gap-1 font-medium text-gray-800 dark:text-gray-200 hover:text-blue-600 dark:hover:text-blue-400 group cursor-pointer transition-colors p-1 -m-1 rounded hover:bg-gray-100/70 dark:hover:bg-gray-600/50"
                                            >
                                                <span>Unit</span>
                                                <span className="flex flex-col ml-1">
                                                    {sortBy === 'kode_unit' ? (
                                                        sortDirection === 'asc' ? <ArrowUp size={14} className="text-blue-600 dark:text-blue-400" /> : <ArrowDown size={14} className="text-blue-600 dark:text-blue-400" />
                                                    ) : (
                                                        <ArrowUpDown size={14} className="text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                                                    )}
                                                </span>
                                            </button>
                                        </th>
                                        <th className="w-[125px] min-w-[125px] px-3 py-3 border-b border-l border-gray-300 dark:border-gray-600 font-medium select-none">
                                            <button
                                                type="button"
                                                onClick={() => handleSort('tipe_unit')}
                                                className="inline-flex items-center gap-1 font-medium text-gray-800 dark:text-gray-200 hover:text-blue-600 dark:hover:text-blue-400 group cursor-pointer transition-colors p-1 -m-1 rounded hover:bg-gray-100/70 dark:hover:bg-gray-600/50"
                                            >
                                                <span>Biro Unit</span>
                                                <span className="flex flex-col ml-1">
                                                    {sortBy === 'tipe_unit' ? (
                                                        sortDirection === 'asc' ? <ArrowUp size={14} className="text-blue-600 dark:text-blue-400" /> : <ArrowDown size={14} className="text-blue-600 dark:text-blue-400" />
                                                    ) : (
                                                        <ArrowUpDown size={14} className="text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                                                    )}
                                                </span>
                                            </button>
                                        </th>
                                        <th className="px-6 py-3 border-b border-l border-gray-300 dark:border-gray-600 font-medium select-none">
                                            <button
                                                type="button"
                                                onClick={() => handleSort('nama_unit')}
                                                className="inline-flex items-center gap-1 font-medium text-gray-800 dark:text-gray-200 hover:text-blue-600 dark:hover:text-blue-400 group cursor-pointer transition-colors p-1 -m-1 rounded hover:bg-gray-100/70 dark:hover:bg-gray-600/50"
                                            >
                                                <span>Nama Unit</span>
                                                <span className="flex flex-col ml-1">
                                                    {sortBy === 'nama_unit' ? (
                                                        sortDirection === 'asc' ? <ArrowUp size={14} className="text-blue-600 dark:text-blue-400" /> : <ArrowDown size={14} className="text-blue-600 dark:text-blue-400" />
                                                    ) : (
                                                        <ArrowUpDown size={14} className="text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                                                    )}
                                                </span>
                                            </button>
                                        </th>
                                        <th className="w-[240px] min-w-[240px] px-6 py-3 border-b border-l border-gray-300 dark:border-gray-600 font-medium">Kepala Unit</th>
                                        <th className="w-[180px] min-w-[180px] px-4 py-3 border-b border-l border-gray-300 dark:border-gray-600 font-medium">Alur Persetujuan RKA</th>
                                        <th className="w-[180px] min-w-[180px] px-4 py-3 border-b border-l border-gray-300 dark:border-gray-600 font-medium">Alur Persetujuan Pencairan</th>
                                        {isAdmin() && <th className="w-[112px] min-w-[112px] px-2 py-3 border-b border-l border-gray-300 dark:border-gray-600 font-medium text-center">Aksi</th>}
                                    </tr>
                                </thead>
                                <tbody>
                                    {visibleUnits.length > 0 ? (
                                        visibleUnits.map((unit) => (
                                            <tr key={unit.id_unit} className="bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700 transition">
                                                <td className="w-[110px] min-w-[110px] px-3 py-4 border-b border-gray-300 dark:border-gray-700 font-medium text-gray-900 dark:text-white">
                                                    {unit.kode_unit}
                                                </td>
                                                <td className="w-[125px] min-w-[125px] px-3 py-4 border-b border-l border-gray-300 dark:border-gray-700 text-gray-800 dark:text-gray-200">
                                                    {unit.tipe_unit || '-'}
                                                </td>
                                                <td className="px-6 py-4 border-b border-l border-gray-300 dark:border-gray-700 text-gray-800 dark:text-gray-200">
                                                    {unit.nama_unit}
                                                </td>
                                                <td className="w-[240px] min-w-[240px] px-6 py-4 border-b border-l border-gray-300 dark:border-gray-700 text-gray-800 dark:text-gray-200">
                                                    {unit.kepala?.nama_lengkap || '-'}
                                                </td>
                                                <td className="w-[180px] min-w-[180px] px-4 py-4 border-b border-l border-gray-300 dark:border-gray-700 text-gray-800 dark:text-gray-200">
                                                    {unit.approval_path?.name || '-'}
                                                </td>
                                                <td className="w-[180px] min-w-[180px] px-4 py-4 border-b border-l border-gray-300 dark:border-gray-700 text-gray-800 dark:text-gray-200">
                                                    {unit.pencairan_approval_path?.name || '-'}
                                                </td>
                                                
                                                {/* Kolom Aksi Icon Saja */}
                                                {isAdmin() && (
                                                    <td className="w-[112px] min-w-[112px] px-2 py-4 border-b border-l border-gray-300 dark:border-gray-700 text-center">
                                                        <ActionGroup>
                                                            <ActionButton
                                                                variant="edit"
                                                                tooltip="Edit Unit"
                                                                href={route('unit.edit', unit.uuid)}
                                                            />
                                                            <ActionButton
                                                                variant="delete"
                                                                tooltip="Hapus Unit"
                                                                onClick={() => handleDelete(unit.uuid)}
                                                            />
                                                        </ActionGroup>
                                                    </td>
                                                )}
                                            </tr>
                                        ))
                                    ) : (
                                        <tr>
                                            <td colSpan="6" className="px-6 py-8 text-center text-sm text-gray-500 border-b border-gray-300">
                                                Tidak ada data unit ditemukan.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {filteredUnits.length > 0 && (
                            <div className="mt-5 flex flex-col sm:flex-row items-center justify-between gap-3">
                                <div className="flex items-center gap-3 text-sm text-gray-600 dark:text-gray-300">
                                    <div className="flex items-center gap-2">
                                        <span>Tampilkan</span>
                                        <div className="w-20">
                                            <CustomSelect
                                                value={String(perPage)}
                                                onChange={(e) => { setPerPage(Number(e.target.value)); setCurrentPage(1); }}
                                                options={[10, 15, 25, 50, 100].map(n => ({ value: String(n), label: String(n) }))}
                                                className="h-8 text-xs py-1 px-2"
                                            />
                                        </div>
                                    </div>
                                    <span>Menampilkan {(currentPage - 1) * perPage + 1}–{Math.min(currentPage * perPage, filteredUnits.length)} dari {filteredUnits.length} unit</span>
                                </div>
                                <div className="flex gap-2">
                                    <button type="button" disabled={currentPage <= 1} onClick={() => setCurrentPage(p => p - 1)} className="px-3 py-1 text-sm border rounded-md transition-colors bg-white text-gray-700 border-gray-300 hover:bg-gray-50 disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed dark:bg-gray-800 dark:text-gray-300 dark:border-gray-600">« Previous</button>
                                    {Array.from({ length: pageCount }, (_, i) => i + 1).map(page => <button type="button" key={page} onClick={() => setCurrentPage(page)} className={`px-3 py-1 text-sm border rounded-md transition-colors ${page === currentPage ? 'bg-yellow-500 text-white border-yellow-500' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-600'}`}>{page}</button>)}
                                    <button type="button" disabled={currentPage >= pageCount} onClick={() => setCurrentPage(p => p + 1)} className="px-3 py-1 text-sm border rounded-md transition-colors bg-white text-gray-700 border-gray-300 hover:bg-gray-50 disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed dark:bg-gray-800 dark:text-gray-300 dark:border-gray-600">Next »</button>
                                </div>
                            </div>
                        )}

                    </div>
                </div>
            </div>
        </AuthenticatedLayout>
    );
}
