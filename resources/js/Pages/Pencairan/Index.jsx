import React, { useState, useEffect, Component } from 'react';

class ErrorBoundary extends Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false, error: null, errorInfo: null };
    }
    static getDerivedStateFromError(error) {
        return { hasError: true, error };
    }
    componentDidCatch(error, errorInfo) {
        this.setState({ errorInfo });
    }
    render() {
        if (this.state.hasError) {
            return (
                <div className="p-8 m-8 bg-red-50 border border-red-200 rounded-lg shadow-sm">
                    <h2 className="text-xl font-bold text-red-700 mb-4">A Component Crashed</h2>
                    <pre className="p-4 bg-white rounded border border-red-100 text-red-600 text-sm overflow-x-auto">
                        {this.state.error && this.state.error.toString()}
                    </pre>
                    <pre className="mt-4 p-4 bg-white rounded border border-red-100 text-red-500 text-xs overflow-x-auto">
                        {this.state.errorInfo && this.state.errorInfo.componentStack}
                    </pre>
                </div>
            );
        }
        return this.props.children;
    }
}
import { Head, Link, router } from '@inertiajs/react';
import AuthenticatedLayout from '@/Layouts/AuthenticatedLayout';
import { Plus, Search, Send, Edit2, FileDown, Eye, Save, Info, ArrowUp, ArrowDown, ArrowUpDown, FileSpreadsheet, X } from 'lucide-react';
import CustomSelect from '@/Components/CustomSelect';
import DateInput from '@/Components/DateInput';
import FieldTooltipError from '@/Components/FieldTooltipError';
import ActionButton, { ActionGroup } from '@/Components/ActionButton';
import StatusBadge from '@/Components/StatusBadge';
import Modal from '@/Components/Modal';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/Components/ui/tooltip';
import { toast } from 'sonner';
import { usePermission } from '@/hooks/usePermission';
import { exportToExcel } from '@/Utils/exportToExcel';
import { useResizableTable } from '@/hooks/useResizableTable';

const formatDate = (value) => {
    if (!value) return '-';
    try {
        return new Date(value).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    } catch {
        return value;
    }
};

const formatPelaksanaan = (mulai, akhir) => {
    if (!mulai && !akhir) return '-';
    if (!mulai) return formatDate(akhir);
    if (!akhir) return formatDate(mulai);

    const fmtMulai = formatDate(mulai);
    const fmtAkhir = formatDate(akhir);

    if (fmtMulai === fmtAkhir) {
        return fmtMulai;
    }

    return (
        <>
            {fmtMulai} <br /> s.d <br /> {fmtAkhir}
        </>
    );
};

export default function Index(props) {
    return (
        <ErrorBoundary>
            <IndexContent {...props} />
        </ErrorBoundary>
    );
}

function IndexContent({ auth, pencairans, filters, tahunAnggarans, units = [], flash = {}, statuses = [], rkatList = [] }) {
    const { isAdmin } = usePermission();
    const { tableRef } = useResizableTable('pencairan_index');
    const [searchTerm, setSearchTerm] = useState(filters?.search || '');
    const [tahun, setTahun] = useState(filters?.tahun || '');
    const [bulan, setBulan] = useState(filters?.bulan || '');
    const [status, setStatus] = useState(filters?.status || '');
    const [unitId, setUnitId] = useState(filters?.unit_id || '');
    const [perPage, setPerPage] = useState(filters?.per_page || '15');
    const [sortBy, setSortBy] = useState(filters?.sort_by || 'created_at');
    const [sortDirection, setSortDirection] = useState(filters?.sort_direction || 'desc');
    const [submittingId, setSubmittingId] = useState(null);

    useEffect(() => {
        if (flash?.success) toast.success(flash.success);
        if (flash?.error) toast.error(flash.error);
    }, [flash]);

    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [editingPencairanObj, setEditingPencairanObj] = useState(null);
    const [selectedHeaderId, setSelectedHeaderId] = useState('');
    const [namaPencairan, setNamaPencairan] = useState('');
    const [namaPencairanError, setNamaPencairanError] = useState('');
    const [items, setItems] = useState([]);
    const [volumeErrors, setVolumeErrors] = useState({});

    const getStatusColor = (status) => {
        if (!status) return 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400';
        const s = status.toLowerCase();
        if (s.includes('disetujui_final') || s.includes('disetujui final')) return 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400';
        if (s.includes('ditolak')) return 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400';
        if (s.includes('revisi')) return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400';
        if (s.includes('draft')) return 'bg-gray-200 text-gray-800 dark:bg-gray-700/50 dark:text-gray-300';
        return 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400';
    };

    const formatCurrency = (val) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(val);
    const formatVolume = (value) => new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(Number(value) || 0);
    const getVolumeLabel = (item, second = false) => second
        ? (item.satuan2 || '—')
        : (item.satuan || 'Satuan');
    const getPayoutSubtotal = (item) => {
        const volume1 = Number(item.volume_pencairan) || 0;
        const volume2 = Number(item.volume_pencairan2) || 0;
        const nominal = Number(item.nominal_pencairan) || 0;
        const quantity = volume1 > 0 && volume2 > 0 ? volume1 * volume2 : volume1 || volume2;
        return quantity * nominal;
    };

    useEffect(() => {
        if (selectedHeaderId) {
            const selectedRkat = rkatList.find(r => r.id_header === parseInt(selectedHeaderId));
            if (selectedRkat && selectedRkat.rab_items) {
                setItems(selectedRkat.rab_items.map(item => {
                    let volumePencairan = 0;
                    let volumePencairan2 = 0;
                    let nominalPencairan = item.harga_satuan;
                    let isSelected = false;
                    let remainingVol = item.remaining_volume;
                    let remainingVol2 = item.remaining_volume2;
                    let remainingNom = item.remaining_nominal;

                    if (editingPencairanObj && editingPencairanObj.items) {
                        const editItem = editingPencairanObj.items.find(i => i.id_rkat_rab_item === item.id);
                        if (editItem) {
                            volumePencairan = parseFloat(editItem.volume_pencairan);
                            volumePencairan2 = parseFloat(editItem.volume_pencairan2) || 0;
                            nominalPencairan = parseFloat(editItem.nominal_pencairan);
                            isSelected = true;
                            remainingVol += volumePencairan;
                            remainingVol2 += volumePencairan2;
                            remainingNom += parseFloat(editItem.sub_total_pencairan);
                        }
                    }

                    return {
                        ...item,
                        remaining_volume: remainingVol,
                        remaining_nominal: remainingNom,
                        volume_pencairan: volumePencairan,
                        volume_pencairan2: volumePencairan2,
                        remaining_volume2: remainingVol2,
                        nominal_pencairan: nominalPencairan,
                        is_selected: isSelected
                    };
                }));
            } else {
                setItems([]);
            }
        } else {
            setItems([]);
        }
    }, [selectedHeaderId, rkatList, editingPencairanObj]);

    const handleItemChange = (id, field, value) => {
        const item = items.find((currentItem) => currentItem.id === id);
        if (item && (field === 'volume_pencairan' || field === 'volume_pencairan2')) {
            const nextItem = { ...item, [field]: value };
            const volume1 = Number(nextItem.volume_pencairan) || 0;
            const volume2 = Number(nextItem.volume_pencairan2) || 0;
            const subtotal = getPayoutSubtotal(nextItem);
            const errorKey1 = `${id}_volume_pencairan`;
            const errorKey2 = `${id}_volume_pencairan2`;
            const max1 = Number(item.remaining_volume) || 0;
            const max2 = Number(item.remaining_volume2) || 0;
            const nextErrors = {};

            if (volume1 > max1) nextErrors[errorKey1] = `Nilai maksimal adalah ${formatVolume(max1)}.`;
            if (volume2 > max2) nextErrors[errorKey2] = `Nilai maksimal adalah ${formatVolume(max2)}.`;
            if (subtotal > Number(item.remaining_nominal)) {
                const amountErrorKey = field === 'volume_pencairan2' ? errorKey2 : errorKey1;
                nextErrors[amountErrorKey] = `Melebihi sisa nominal ${formatCurrency(item.remaining_nominal)}.`;
            }

            setVolumeErrors((currentErrors) => {
                const updatedErrors = { ...currentErrors };
                delete updatedErrors[errorKey1];
                delete updatedErrors[errorKey2];
                return { ...updatedErrors, ...nextErrors };
            });
        }
        setItems(items.map(item => {
            if (item.id === id) {
                return { ...item, [field]: value };
            }
            return item;
        }));
    };

    const toggleItem = (id) => {
        setItems(items.map(item => {
            if (item.id === id) {
                const select = !item.is_selected;
                return { ...item, is_selected: select, volume_pencairan: select ? item.remaining_volume : 0, volume_pencairan2: select && item.can_disburse_volume2 ? item.remaining_volume2 : 0 };
            }
            return item;
        }));
    };

    const toggleSelectAll = () => {
        const allSelected = items.length > 0 && items.every(item => item.is_selected);
        setItems(items.map(item => {
            const select = !allSelected;
            return { ...item, is_selected: select, volume_pencairan: select ? item.remaining_volume : 0, volume_pencairan2: select && item.can_disburse_volume2 ? item.remaining_volume2 : 0 };
        }));
    };

    const handleSubmitCreate = (e) => {
        e.preventDefault();
        
        if (!selectedHeaderId) {
            toast.error('Pilih RKAT terlebih dahulu');
            return;
        }

        if (!namaPencairan.trim()) {
            setNamaPencairanError('Harap isi bidang ini.');
            return;
        }
        setNamaPencairanError('');

        const selectedItems = items.filter(i => i.is_selected && (Number(i.volume_pencairan) > 0 || Number(i.volume_pencairan2) > 0));
        
        if (selectedItems.length === 0) {
            toast.error('Pilih minimal 1 item untuk dicairkan dan tentukan volumenya');
            return;
        }

        const itemMelebihiSisa = selectedItems.find((item) => {
            const volume = Number(item.volume_pencairan);
            const volume2 = Number(item.volume_pencairan2);
            const subtotal = getPayoutSubtotal(item);
            return volume > Number(item.remaining_volume) || volume2 > Number(item.remaining_volume2) || subtotal > Number(item.remaining_nominal);
        });

        if (itemMelebihiSisa) {
            const errors = {};
            selectedItems.forEach((item) => {
                const volume1 = Number(item.volume_pencairan) || 0;
                const volume2 = Number(item.volume_pencairan2) || 0;
                const subtotal = getPayoutSubtotal(item);

                if (volume1 > Number(item.remaining_volume)) {
                    errors[`${item.id}_volume_pencairan`] = `Nilai maksimal adalah ${formatVolume(item.remaining_volume)}.`;
                }
                if (volume2 > Number(item.remaining_volume2)) {
                    errors[`${item.id}_volume_pencairan2`] = `Nilai maksimal adalah ${formatVolume(item.remaining_volume2)}.`;
                }
                if (subtotal > Number(item.remaining_nominal)) {
                    const targetField = volume2 > 0 ? 'volume_pencairan2' : 'volume_pencairan';
                    errors[`${item.id}_${targetField}`] = `Melebihi sisa nominal ${formatCurrency(item.remaining_nominal)}.`;
                }
            });
            setVolumeErrors(errors);
            return;
        }

        const payload = {
            id_header: selectedHeaderId,
            nama_pencairan: namaPencairan,
            items: selectedItems.map(i => ({
                id: i.id,
                volume_pencairan: parseFloat(i.volume_pencairan),
                volume_pencairan2: parseFloat(i.volume_pencairan2),
                nominal_pencairan: parseFloat(i.nominal_pencairan)
            }))
        };

        const totalCair = selectedItems.reduce((sum, item) => sum + getPayoutSubtotal(item), 0);

        toast("Konfirmasi Simpan", {
            description: `Yakin ingin menyimpan pengajuan pencairan ini? Total pencairan adalah ${formatCurrency(totalCair)}.`,
            action: {
                label: "Ya, Simpan",
                onClick: () => {
                    const toastId = toast.loading('Sedang menyimpan draft pencairan...');
                    const submitRoute = editingPencairanObj 
                        ? route('pencairan.update', editingPencairanObj.uuid || editingPencairanObj.id_pencairan)
                        : route('pencairan.store');
                    
                    const method = editingPencairanObj ? 'put' : 'post';

                    router[method](submitRoute, payload, {
                        onSuccess: () => {
                            toast.success("Berhasil disimpan!", { id: toastId, description: "Pengajuan pencairan telah berhasil disimpan." });
                            setIsCreateModalOpen(false);
                            setEditingPencairanObj(null);
                            setSelectedHeaderId('');
                            setNamaPencairan('');
                            setItems([]);
                        },
                        onError: (err) => {
                            console.error("Error:", err);
                            toast.error("Gagal Menyimpan", { id: toastId, description: "Terdapat kesalahan saat menyimpan." });
                        },
                        onFinish: () => {
                            toast.dismiss(toastId);
                        }
                    });
                }
            }
        });
    };

    const applyFilters = (newSearch, newTahun, newBulan, newStatus, newUnitId, newPerPage, newSortBy = sortBy, newSortDirection = sortDirection) => {
        router.get(
            route('pencairan.index'),
            { search: newSearch, tahun: newTahun, bulan: newBulan, status: newStatus, unit_id: newUnitId, per_page: newPerPage, sort_by: newSortBy, sort_direction: newSortDirection },
            { only: ['pencairans'], preserveState: true, preserveUrl: true, preserveScroll: true, replace: true }
        );
    };

    const handleSort = (field) => {
        const newDirection = (sortBy === field && sortDirection === 'asc') ? 'desc' : 'asc';
        setSortBy(field);
        setSortDirection(newDirection);
        applyFilters(searchTerm, tahun, bulan, status, unitId, perPage, field, newDirection);
    };

    const handleSearchChange = (e) => {
        setSearchTerm(e.target.value);
    };

    const handleSearchKeyDown = (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            applyFilters(searchTerm, tahun, bulan, status, unitId, perPage, sortBy, sortDirection);
        }
    };

    const resetSearch = () => { setSearchTerm(''); applyFilters('', tahun, bulan, status, unitId, perPage, sortBy, sortDirection); };

    const handlePerPageChange = (val) => {
        setPerPage(val);
        applyFilters(searchTerm, tahun, bulan, status, unitId, val, sortBy, sortDirection);
    };

    const handleFilterChange = (filterType, value) => {
        if (filterType === 'tahun') {
            setTahun(value);
            applyFilters(searchTerm, value, bulan, status, unitId, perPage, sortBy, sortDirection);
        } else if (filterType === 'bulan') {
            setBulan(value);
            applyFilters(searchTerm, tahun, value, status, unitId, perPage, sortBy, sortDirection);
        } else if (filterType === 'status') {
            setStatus(value);
            applyFilters(searchTerm, tahun, bulan, value, unitId, perPage, sortBy, sortDirection);
        } else if (filterType === 'unit_id') {
            setUnitId(value);
            applyFilters(searchTerm, tahun, bulan, status, value, perPage, sortBy, sortDirection);
        }
    };

    const handleEdit = (item) => {
        setEditingPencairanObj(item);
        setSelectedHeaderId(item.id_header);
        setNamaPencairan(item.nama_pencairan);
        setIsCreateModalOpen(true);
    };

    const handleAjukan = (item) => {
        const itemId = item.uuid || item.id_pencairan;
        if (submittingId) return;
        toast.dismiss();

        toast("Konfirmasi Pengajuan", {
            id: `konfirmasi-pencairan-${itemId}`,
            description: "Apakah Anda yakin ingin mengajukan pencairan ini?",
            action: {
                label: "Ya, Ajukan",
                onClick: () => {
                    if (submittingId) return;
                    toast.dismiss();
                    setSubmittingId(itemId);
                    const toastId = toast.loading("Sedang mengirim pengajuan...");
                    router.post(route('pencairan.submit', itemId), {}, {
                        onSuccess: (page) => {
                            const error = page.props?.flash?.error;
                            if (error) toast.error("Gagal Mengajukan", { id: toastId, description: error });
                            else toast.success(page.props?.flash?.success || "Berhasil", { id: toastId, description: "Pengajuan pencairan berhasil dikirim." });
                        },
                        onError: (err) => {
                            toast.error("Gagal Mengajukan", { id: toastId, description: err?.message || "Terjadi kesalahan saat mengirim pengajuan." });
                        },
                        onFinish: () => {
                            setSubmittingId(null);
                        }
                    });
                }
            },
            cancel: {
                label: "Batal",
                onClick: () => toast.dismiss()
            }
        });
    };

    const handleExportExcel = () => {
        if (!pencairans?.data || pencairans.data.length === 0) return;
        const exportData = pencairans.data.map((item, index) => {
            const rkat = item.rkat_header || item.rkatHeader;
            const details = rkat?.rkat_details || rkat?.rkatDetails || [];
            const firstDetail = details[0];
            const nominalPencairan = (item.items || []).reduce((acc, i) => acc + (parseFloat(i.sub_total_pencairan) || 0), 0);

            let tglPelak = '-';
            if (firstDetail?.jadwal_pelaksanaan_mulai || firstDetail?.jadwal_pelaksanaan_akhir) {
                const m = firstDetail.jadwal_pelaksanaan_mulai ? formatDate(firstDetail.jadwal_pelaksanaan_mulai) : '';
                const a = firstDetail.jadwal_pelaksanaan_akhir ? formatDate(firstDetail.jadwal_pelaksanaan_akhir) : '';
                tglPelak = m === a ? m : `${m} s.d ${a}`;
            }

            return {
                'No': (pencairans.from || 1) + index,
                'Nama Pencairan / Dokumen': item.nama_pencairan || rkat?.nomor_dokumen || '-',
                'Nomor RKAT': rkat?.nomor_dokumen || '-',
                'Unit': rkat?.unit?.nama_unit || '-',
                'Status Pencairan': (item.status_pencairan || '-').replace(/_/g, ' '),
                'Tanggal Pengajuan': formatDate(item.tanggal_pengajuan),
                'Tanggal Pelaksanaan': tglPelak,
                'Nominal Pencairan (Rp)': nominalPencairan
            };
        });

        exportToExcel(exportData, `Daftar_Pencairan_${new Date().toISOString().slice(0, 10)}.xlsx`, 'Daftar Pencairan');
    };

    const isLocked = !!flash.error;

    return (
        <AuthenticatedLayout
            user={auth.user}
            header={<h2 className="font-semibold text-xl text-gray-800 dark:text-gray-200 leading-tight">Daftar Pencairan Dana</h2>}
        >
            <Head title="Daftar Pencairan Dana" />

            <div className="py-6">
                <div className="w-full max-w-none px-2 sm:px-6 lg:px-8">
                    <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-6">
                        Pencairan Dana
                    </h1>

                    <div className="bg-white dark:bg-gray-800 shadow rounded-lg p-6 border-l-4 border-teal-500 mb-6 space-y-4">
                        {/* Baris 1: Search & Tombol Action */}
                        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 w-full">
                            <div className="relative w-full sm:flex-1 max-w-2xl">
                                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                    <Search size={18} className="text-gray-400" />
                                </div>
                                <input
                                    type="text"
                                    value={searchTerm}
                                    onChange={handleSearchChange}
                                    onKeyDown={handleSearchKeyDown}
                                    placeholder="Cari nomor dokumen rkat atau unit..."
                                    className="pl-10 pr-11 h-11 block w-full bg-gray-50 border-gray-200 rounded-lg focus:border-teal-500 focus:bg-white focus:ring-4 focus:ring-teal-500/10 text-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white dark:placeholder-gray-400 transition-all"
                                />
                                {searchTerm && <button type="button" onClick={resetSearch} aria-label="Reset pencarian" title="Reset pencarian" className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-white"><X size={18} /></button>}
                            </div>

                            <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
                                <button
                                    onClick={handleExportExcel}
                                    disabled={!pencairans?.data || pencairans.data.length === 0}
                                    className="h-11 flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-sm font-bold transition whitespace-nowrap shadow-md disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    <FileSpreadsheet size={18} />
                                    Export Excel
                                </button>

                                <button
                                    onClick={() => {
                                        if (!isLocked) setIsCreateModalOpen(true);
                                    }}
                                    className={`h-11 flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-6 py-2 rounded-lg text-sm font-bold transition whitespace-nowrap shadow-md ${isLocked
                                        ? 'bg-gray-200 dark:bg-gray-700 text-gray-400 cursor-not-allowed'
                                        : 'bg-teal-600 hover:bg-teal-700 text-white active:scale-95'
                                        }`}
                                >
                                    <Plus size={18} />
                                    Baru
                                </button>
                            </div>
                        </div>

                        {/* Baris 2: Filters Grid */}
                        <div className="pt-4 border-t border-gray-100 dark:border-gray-700">
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                <div>
                                    <CustomSelect
                                        value={tahun}
                                        onChange={(e) => handleFilterChange('tahun', e.target.value)}
                                        className="h-11 w-full"
                                        options={[
                                            { value: '', label: 'Semua Tahun' },
                                            ...(tahunAnggarans || []).map(th => ({ value: th, label: th }))
                                        ]}
                                    />
                                </div>

                                <div>
                                    <CustomSelect
                                        value={bulan}
                                        onChange={(e) => handleFilterChange('bulan', e.target.value)}
                                        className="h-11 w-full"
                                        options={[
                                            { value: '', label: 'Semua Bulan' },
                                            { value: '1', label: 'Januari' },
                                            { value: '2', label: 'Februari' },
                                            { value: '3', label: 'Maret' },
                                            { value: '4', label: 'April' },
                                            { value: '5', label: 'Mei' },
                                            { value: '6', label: 'Juni' },
                                            { value: '7', label: 'Juli' },
                                            { value: '8', label: 'Agustus' },
                                            { value: '9', label: 'September' },
                                            { value: '10', label: 'Oktober' },
                                            { value: '11', label: 'November' },
                                            { value: '12', label: 'Desember' }
                                        ]}
                                    />
                                </div>

                                {isAdmin() && units.length > 0 && (
                                    <div>
                                        <CustomSelect
                                            value={unitId}
                                            onChange={(e) => handleFilterChange('unit_id', e.target.value)}
                                            className="h-11 w-full"
                                            options={[
                                                { value: '', label: 'Semua Unit Kerja' },
                                                ...units.map(u => ({ value: u.id_unit, label: u.nama_unit }))
                                            ]}
                                        />
                                    </div>
                                )}

                                <div>
                                    <CustomSelect
                                        value={status}
                                        onChange={(e) => handleFilterChange('status', e.target.value)}
                                        className="h-11 w-full"
                                        options={[
                                            { value: '', label: 'Semua Status' },
                                            ...(statuses || []).map(s => ({
                                                value: s,
                                                label: (s || '').replace(/_/g, ' ')
                                            }))
                                        ]}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>


                    <div className="overflow-x-auto rounded-lg border border-gray-300 dark:border-gray-700 mt-4">
                        <table ref={tableRef} className="min-w-full text-sm text-left text-gray-600 dark:text-gray-400 border-collapse">
                            <thead className="bg-gray-50 dark:bg-gray-700 text-gray-800 dark:text-gray-200">
                                <tr>
                                    <th className="px-4 py-3 border-b border-gray-300 dark:border-gray-600 font-medium text-center uppercase tracking-wider text-xs">No</th>
                                    <th className="px-6 py-3 border-b border-l border-gray-300 dark:border-gray-600 font-medium uppercase tracking-wider text-xs select-none">
                                        <button
                                            type="button"
                                            onClick={() => handleSort('nomor_dokumen')}
                                            className="inline-flex items-center gap-1.5 font-medium uppercase tracking-wider text-xs text-gray-800 dark:text-gray-200 hover:text-indigo-600 dark:hover:text-indigo-400 group cursor-pointer transition-colors p-1 -m-1 rounded hover:bg-gray-100/70 dark:hover:bg-gray-600/50"
                                        >
                                            <span>Nomor RKAT</span>
                                            <span className="flex flex-col ml-1">
                                                {sortBy === 'nomor_dokumen' ? (
                                                    sortDirection === 'asc' ? <ArrowUp size={14} className="text-indigo-600 dark:text-indigo-400" /> : <ArrowDown size={14} className="text-indigo-600 dark:text-indigo-400" />
                                                ) : (
                                                    <ArrowUpDown size={14} className="text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                                                )}
                                            </span>
                                        </button>
                                    </th>
                                    <th className="px-6 py-3 border-b border-l border-gray-300 dark:border-gray-600 font-medium uppercase tracking-wider text-xs select-none">
                                        <button
                                            type="button"
                                            onClick={() => handleSort('unit')}
                                            className="inline-flex items-center gap-1.5 font-medium uppercase tracking-wider text-xs text-gray-800 dark:text-gray-200 hover:text-indigo-600 dark:hover:text-indigo-400 group cursor-pointer transition-colors p-1 -m-1 rounded hover:bg-gray-100/70 dark:hover:bg-gray-600/50"
                                        >
                                            <span>Unit</span>
                                            <span className="flex flex-col ml-1">
                                                {sortBy === 'unit' ? (
                                                    sortDirection === 'asc' ? <ArrowUp size={14} className="text-indigo-600 dark:text-indigo-400" /> : <ArrowDown size={14} className="text-indigo-600 dark:text-indigo-400" />
                                                ) : (
                                                    <ArrowUpDown size={14} className="text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                                                )}
                                            </span>
                                        </button>
                                    </th>
                                    <th className="px-6 py-3 border-b border-l border-gray-300 dark:border-gray-600 font-medium text-center uppercase tracking-wider text-xs select-none">
                                        <button
                                            type="button"
                                            onClick={() => handleSort('status_pencairan')}
                                            className="inline-flex items-center justify-center gap-1.5 font-medium uppercase tracking-wider text-xs text-gray-800 dark:text-gray-200 hover:text-indigo-600 dark:hover:text-indigo-400 group cursor-pointer transition-colors p-1 -m-1 rounded hover:bg-gray-100/70 dark:hover:bg-gray-600/50"
                                        >
                                            <span>Status</span>
                                            <span className="flex flex-col ml-1">
                                                {sortBy === 'status_pencairan' ? (
                                                    sortDirection === 'asc' ? <ArrowUp size={14} className="text-indigo-600 dark:text-indigo-400" /> : <ArrowDown size={14} className="text-indigo-600 dark:text-indigo-400" />
                                                ) : (
                                                    <ArrowUpDown size={14} className="text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                                                )}
                                            </span>
                                        </button>
                                    </th>
                                    <th className="px-6 py-3 border-b border-l border-gray-300 dark:border-gray-600 font-medium text-center uppercase tracking-wider text-xs select-none">
                                        <button
                                            type="button"
                                            onClick={() => handleSort('tanggal_pengajuan')}
                                            className="inline-flex items-center justify-center gap-1.5 font-medium uppercase tracking-wider text-xs text-gray-800 dark:text-gray-200 hover:text-indigo-600 dark:hover:text-indigo-400 group cursor-pointer transition-colors p-1 -m-1 rounded hover:bg-gray-100/70 dark:hover:bg-gray-600/50"
                                        >
                                            <span>Tgl Pengajuan</span>
                                            <span className="flex flex-col ml-1">
                                                {sortBy === 'tanggal_pengajuan' ? (
                                                    sortDirection === 'asc' ? <ArrowUp size={14} className="text-indigo-600 dark:text-indigo-400" /> : <ArrowDown size={14} className="text-indigo-600 dark:text-indigo-400" />
                                                ) : (
                                                    <ArrowUpDown size={14} className="text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                                                )}
                                            </span>
                                        </button>
                                    </th>
                                    <th className="px-6 py-3 border-b border-l border-gray-300 dark:border-gray-600 font-medium text-center uppercase tracking-wider text-xs">Tanggal Pelaksanaan</th>
                                    <th className="px-6 py-3 border-b border-l border-gray-300 dark:border-gray-600 font-medium text-center uppercase tracking-wider text-xs">Aksi</th>
                                </tr>
                            </thead>
                            <tbody>
                                    {pencairans.data && pencairans.data.length > 0 ? pencairans.data.map((item, index) => (
                                        <tr key={item.id_pencairan} className="bg-white dark:bg-gray-800 hover:bg-teal-50 dark:hover:bg-teal-900/30 transition-colors">
                                            <td className="px-4 py-4 border-b border-gray-300 dark:border-gray-700 font-medium text-gray-900 dark:text-white text-center">{pencairans.from + index}</td>
                                            <td className="px-6 py-4 border-b border-l border-gray-300 dark:border-gray-700 text-gray-800 dark:text-gray-200 font-medium">
                                                {item.rkat_header ? (
                                                    <Link 
                                                        href={route('daftar-ajuan.show', item.rkat_header.uuid)}
                                                        className="text-teal-600 dark:text-teal-400 hover:text-teal-800 dark:hover:text-teal-300 hover:underline transition-colors"
                                                    >
                                                        {item.rkat_header.nomor_dokumen}
                                                    </Link>
                                                ) : (
                                                    '-'
                                                )}
                                            </td>
                                            <td className="px-6 py-4 border-b border-l border-gray-300 dark:border-gray-700 text-gray-800 dark:text-gray-200">{item.rkat_header?.unit?.nama_unit || '-'}</td>
                                            <td className="px-6 py-4 border-b border-l border-gray-300 dark:border-gray-700 text-center">
                                                <StatusBadge status={item.status_pencairan} type="pencairan" />
                                            </td>
                                            <td className="px-6 py-4 border-b border-l border-gray-300 dark:border-gray-700 text-center text-gray-800 dark:text-gray-200">{formatDate(item.tanggal_pengajuan)}</td>
                                            <td className="px-6 py-4 border-b border-l border-gray-300 dark:border-gray-700 text-center text-gray-800 dark:text-gray-200">
                                                {(() => {
                                                    const details = item.rkat_header?.rkat_details || item.rkat_header?.rkatDetails;
                                                    if (details && details.length > 0 && (details[0]?.jadwal_pelaksanaan_mulai || details[0]?.jadwal_pelaksanaan_akhir)) {
                                                        return (
                                                            <div className="text-xs whitespace-nowrap">
                                                                {formatPelaksanaan(details[0].jadwal_pelaksanaan_mulai, details[0].jadwal_pelaksanaan_akhir)}
                                                            </div>
                                                        );
                                                    }
                                                    return '-';
                                                })()}
                                            </td>
                                            <td className="px-6 py-4 border-b border-l border-gray-300 dark:border-gray-700 text-center">
                                                <ActionGroup>
                                                    <ActionButton
                                                        variant="detail"
                                                        tooltip="Detail Pencairan"
                                                        href={route('pencairan.show', item.uuid || item.id_pencairan)}
                                                    />

                                                    <ActionButton
                                                        variant="export"
                                                        tooltip="Export PDF"
                                                        href={route('pencairan.export', item.uuid || item.id_pencairan)}
                                                        target="_blank"
                                                    />

                                                    {(() => {
                                                        const isBelongsToUnit = auth.user.id_unit && item.rkat_header?.id_unit && String(auth.user.id_unit) === String(item.rkat_header.id_unit);
                                                        const canEditPencairan = (item.status_pencairan === 'Draft' || item.status_pencairan === 'Revisi') && (isAdmin() || auth.user.id_user == item.diajukan_oleh || isBelongsToUnit);
                                                        return canEditPencairan && (
                                                            <>
                                                            <ActionButton
                                                                variant="edit"
                                                                tooltip="Edit Pencairan"
                                                                onClick={() => handleEdit(item)}
                                                            />
                                                            <ActionButton
                                                                variant="submit"
                                                                tooltip="Ajukan Pencairan"
                                                                disabled={submittingId === (item.uuid || item.id_pencairan)}
                                                                onClick={() => handleAjukan(item)}
                                                            />
                                                            </>
                                                        );
                                                    })()}
                                                </ActionGroup>
                                            </td>
                                        </tr>
                                    )) : (
                                        <tr>
                                            <td colSpan="7" className="px-6 py-12 text-center text-gray-500 dark:text-gray-400">
                                                Tidak ada data pencairan yang sesuai.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                    </div>

                    {/* Pagination — di bawah tabel */}
                    <div className="mt-6 flex flex-col sm:flex-row items-center justify-between gap-4">
                        <div className="flex flex-col sm:flex-row items-center gap-4">
                            <div className="flex items-center gap-2">
                                <span className="text-sm text-gray-600 dark:text-gray-400">Tampilkan</span>
                                <div className="w-20">
                                    <CustomSelect
                                        value={perPage}
                                        onChange={(e) => handlePerPageChange(e.target.value)}
                                        options={[
                                            { value: '10', label: '10' },
                                            { value: '15', label: '15' },
                                            { value: '25', label: '25' },
                                            { value: '50', label: '50' },
                                            { value: '100', label: '100' },
                                            { value: 'all', label: 'Semua' }
                                        ]}
                                        className="h-8 text-xs py-1 px-2"
                                    />
                                </div>
                            </div>
                            <p className="text-sm text-gray-600 dark:text-gray-400">
                                Menampilkan <span className="font-medium text-gray-900 dark:text-white">{pencairans.from || 0}</span> sampai <span className="font-medium text-gray-900 dark:text-white">{pencairans.to || 0}</span> dari <span className="font-medium text-gray-900 dark:text-white">{pencairans.total || 0}</span> data
                            </p>
                        </div>
                        {pencairans.links && pencairans.links.length > 3 && (
                            <div className="flex flex-wrap gap-2">
                                {pencairans.links.map((link, k) => (
                                    link.url ? (
                                        <Link
                                            key={k}
                                            href={link.url}
                                            only={['pencairans']}
                                            preserveScroll
                                            preserveState
                                            preserveUrl
                                            className={`px-3 py-1 text-sm border rounded-md transition-colors ${
                                                link.active
                                                    ? 'bg-teal-600 text-white border-teal-600'
                                                    : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-600'
                                            }`}
                                            dangerouslySetInnerHTML={{ __html: link.label }}
                                        />
                                    ) : (
                                        <span
                                            key={k}
                                            className="px-3 py-1 text-sm border rounded-md bg-gray-100 text-gray-400 cursor-not-allowed dark:bg-gray-700 dark:border-gray-600"
                                            dangerouslySetInnerHTML={{ __html: link.label }}
                                        />
                                    )
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            <Modal show={isCreateModalOpen} onClose={() => setIsCreateModalOpen(false)} maxWidth="7xl">
                <div className="p-6">
                    <div className="mb-4 flex items-center justify-between pb-3">
                        <h3 className="text-xl font-bold text-gray-900 dark:text-white">Pengajuan Pencairan Dana</h3>
                        <button onClick={() => setIsCreateModalOpen(false)} className="text-gray-400 hover:text-gray-500">
                            <span className="sr-only">Close</span>
                            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
                            </svg>
                        </button>
                    </div>

                    <div className="mb-6 bg-blue-50 dark:bg-blue-900/20 text-blue-800 dark:text-blue-300 p-4 rounded-lg flex gap-3 text-sm">
                        <Info className="shrink-0 mt-0.5" size={18} />
                        <div>
                            <p className="font-semibold mb-1">Pencairan Bertahap</p>
                            <p>Anda dapat mengajukan pencairan dana berkali-kali untuk RKAT yang sama. Setiap pengajuan mengurangi sisa volume dan sisa nominal item; tahap berikutnya dapat diajukan selama keduanya masih tersedia.</p>
                        </div>
                    </div>

                    <form onSubmit={handleSubmitCreate} className="space-y-6">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                    Dokumen RKAT
                                </label>
                                <CustomSelect
                                    value={selectedHeaderId}
                                    onChange={(e) => setSelectedHeaderId(e.target.value)}
                                    options={[
                                        { value: '', label: '- Pilih RKAT -' },
                                        ...(rkatList || []).map(r => ({
                                            value: r.id_header,
                                            label: `${r.nomor_dokumen} - ${r.unit?.nama_unit} (Sisa: ${formatCurrency(r.sisa_anggaran)})`
                                        }))
                                    ]}
                                    className="h-11"
                                    dropdownModal={false}
                                />
                                {rkatList?.length === 0 && (
                                    <p className="mt-2 text-sm text-red-500">Tidak ada RKAT yang memenuhi syarat pencairan saat ini (Sisa anggaran sudah habis atau tidak ada RKAT).</p>
                                )}
                            </div>
                            <div className="relative">
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                                    Nama/Keterangan Pencairan <span className="text-red-500">*</span>
                                </label>
                                <input
                                    type="text"
                                    value={namaPencairan}
                                    onChange={(e) => {
                                        setNamaPencairan(e.target.value);
                                        if (e.target.value.trim()) setNamaPencairanError('');
                                    }}
                                    placeholder="Contoh: Pencairan Tahap 1"
                                    className={`h-11 w-full rounded-md text-gray-900 dark:text-white border-gray-300 dark:border-gray-700 dark:bg-gray-900 focus:border-teal-500 focus:ring-teal-500 shadow-sm ${namaPencairanError ? 'border-rose-500 ring-2 ring-rose-500/20 focus:border-rose-500 focus:ring-rose-500' : ''}`}
                                    aria-invalid={!!namaPencairanError}
                                />
                                <FieldTooltipError message={namaPencairanError} />
                            </div>
                        </div>

                        {items.length > 0 && (
                            <div className="mt-8">
                                <div className="flex items-center justify-between mb-4 pb-2 border-b border-gray-100 dark:border-gray-700">
                                    <h4 className="text-md font-bold text-gray-900 dark:text-white">Rincian Item yang Dicairkan</h4>
                                    <button
                                        type="button"
                                        onClick={toggleSelectAll}
                                        className="text-xs font-semibold text-teal-600 hover:text-teal-700 dark:text-teal-400 dark:hover:text-teal-300 transition cursor-pointer"
                                    >
                                        {items.every(i => i.is_selected) ? 'Batal Pilih Semua' : 'Pilih Semua Item'}
                                    </button>
                                </div>
                                <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
                                    Volume 1 dan volume 2 dapat diisi bersamaan. Jika keduanya diisi, subtotal dihitung dari volume 1 × volume 2 × harga satuan. Sisa tiap volume dan sisa nominal diperiksa terpisah.
                                </p>
                                <div className="max-w-full touch-pan-x overflow-x-auto overscroll-x-contain rounded-lg border border-gray-200 dark:border-gray-700">
                                    <table className="min-w-[1080px] w-full table-fixed divide-y divide-gray-200 dark:divide-gray-700 text-sm">
                                        <colgroup>
                                            <col className="w-14" />
                                            <col className="w-[250px]" />
                                            <col className="w-[180px]" />
                                            <col className="w-[125px]" />
                                            <col className="w-[190px]" />
                                            <col className="w-[155px]" />
                                            <col className="w-[125px]" />
                                        </colgroup>
                                        <thead className="bg-gray-50 dark:bg-gray-700">
                                            <tr>
                                                <th className="px-2.5 py-2 text-left text-xs font-medium text-gray-500 dark:text-gray-200 uppercase tracking-wider">
                                                    <div className="flex items-center gap-2">
                                                        <input
                                                            type="checkbox"
                                                            checked={items.length > 0 && items.every(i => i.is_selected)}
                                                            onChange={toggleSelectAll}
                                                            className="w-4 h-4 text-teal-600 rounded border-gray-300 focus:ring-teal-500 cursor-pointer"
                                                            title="Pilih Semua Item"
                                                        />
                                                        <span>PILIH</span>
                                                    </div>
                                                </th>
                                                <th className="px-2.5 py-2 text-left text-xs font-medium text-gray-500 dark:text-gray-200 uppercase tracking-wider">Item & Harga Satuan Asli</th>
                                                <th className="px-2.5 py-2 text-left text-xs font-medium text-gray-500 dark:text-gray-200 uppercase tracking-wider">Sisa Volume 1 & 2</th>
                                                <th className="px-2.5 py-2 text-right text-xs font-medium text-gray-500 dark:text-gray-200 uppercase tracking-wider">Sisa Nominal</th>
                                                <th className="px-2.5 py-2 text-left text-xs font-medium text-gray-500 dark:text-gray-200 uppercase tracking-wider">Volume Dicairkan 1 & 2</th>
                                                <th className="px-2.5 py-2 text-left text-xs font-medium text-gray-500 dark:text-gray-200 uppercase tracking-wider">Harga Satuan Pencairan</th>
                                                <th className="px-2.5 py-2 text-right text-xs font-medium text-gray-500 dark:text-gray-200 uppercase tracking-wider">Sub Total Cair</th>
                                            </tr>
                                        </thead>
                                        <tbody className="bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700">
                                            {items.map((item) => (
                                                <tr key={item.id} className={item.is_selected ? 'bg-teal-50 dark:bg-teal-900/10' : ''}>
                                                    <td className="px-2.5 py-2 text-center">
                                                        <input
                                                            type="checkbox"
                                                            checked={item.is_selected}
                                                            onChange={() => toggleItem(item.id)}
                                                            className="w-4 h-4 text-teal-600 rounded border-gray-300 focus:ring-teal-500 cursor-pointer"
                                                        />
                                                    </td>
                                                    <td className="px-2.5 py-2 whitespace-normal">
                                                        <div className="font-semibold leading-5 text-gray-900 dark:text-gray-100">{item.deskripsi_item}</div>
                                                        <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">Harga satuan RAB: {formatCurrency(item.harga_satuan)}</div>
                                                    </td>
                                                    <td className="px-2.5 py-2 text-xs text-gray-600 dark:text-gray-300">
                                                        <div className="space-y-1">
                                                            <div><span className="font-semibold text-gray-900 dark:text-white">Vol 1:</span> {formatVolume(item.remaining_volume)} / {formatVolume(item.volume)} {getVolumeLabel(item)}</div>
                                                            <div><span className="font-semibold text-gray-900 dark:text-white">Vol 2:</span> {item.can_disburse_volume2 ? `${formatVolume(item.remaining_volume2)} / ${formatVolume(item.volume2)} ${getVolumeLabel(item, true)}` : '—'}</div>
                                                        </div>
                                                    </td>
                                                    <td className="px-2.5 py-2 whitespace-nowrap text-right text-gray-500 dark:text-gray-400">
                                                        <span className="font-semibold">{formatCurrency(item.remaining_nominal)}</span>
                                                    </td>
                                                    <td className="px-2.5 py-2">
                                                        <div className="space-y-1.5">
                                                            <div className="relative">
                                                                <label className="mb-0.5 block text-[10px] font-medium text-gray-500 dark:text-gray-400">Volume 1 · {getVolumeLabel(item)}</label>
                                                                <input
                                                                    type="number"
                                                                    min="0"
                                                                    step="any"
                                                                    value={item.volume_pencairan}
                                                                    onChange={(e) => handleItemChange(item.id, 'volume_pencairan', e.target.value)}
                                                                    onKeyDown={(e) => {
                                                                        if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                                                                    }}
                                                                    disabled={!item.is_selected}
                                                                    className={`h-8 w-full rounded-md border-gray-300 bg-white px-2 py-1 text-right text-sm font-medium text-gray-900 shadow-sm transition focus:border-teal-500 focus:ring-teal-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white disabled:opacity-50 ${volumeErrors[`${item.id}_volume_pencairan`] ? 'border-rose-500 ring-2 ring-rose-500/20 focus:border-rose-500 focus:ring-rose-500' : ''}`}
                                                                />
                                                                <FieldTooltipError message={volumeErrors[`${item.id}_volume_pencairan`]} />
                                                            </div>
                                                            <div className="relative">
                                                                <label className="mb-0.5 block text-[10px] font-medium text-gray-500 dark:text-gray-400">Volume 2 · {getVolumeLabel(item, true)}</label>
                                                                <input
                                                                    type="number"
                                                                    min="0"
                                                                    step="any"
                                                                    value={item.volume_pencairan2}
                                                                    onChange={(e) => handleItemChange(item.id, 'volume_pencairan2', e.target.value)}
                                                                    onKeyDown={(e) => {
                                                                        if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                                                                    }}
                                                                    disabled={!item.is_selected || !item.can_disburse_volume2}
                                                                    className={`h-8 w-full rounded-md border-gray-300 bg-white px-2 py-1 text-right text-sm font-medium text-gray-900 shadow-sm transition focus:border-teal-500 focus:ring-teal-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white disabled:opacity-50 ${volumeErrors[`${item.id}_volume_pencairan2`] ? 'border-rose-500 ring-2 ring-rose-500/20 focus:border-rose-500 focus:ring-rose-500' : ''}`}
                                                                />
                                                                <FieldTooltipError message={volumeErrors[`${item.id}_volume_pencairan2`]} />
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className="px-2.5 py-2 whitespace-nowrap">
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            value={item.nominal_pencairan}
                                                            onChange={(e) => handleItemChange(item.id, 'nominal_pencairan', e.target.value)}
                                                            onKeyDown={(e) => {
                                                                if (['-', '+', 'e', 'E'].includes(e.key)) {
                                                                    e.preventDefault();
                                                                }
                                                            }}
                                                            disabled={!item.is_selected}
                                                            className="h-8 w-full rounded-md border-gray-300 bg-white px-2 py-1 text-right text-sm font-medium text-gray-900 shadow-sm transition focus:border-teal-500 focus:ring-teal-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white disabled:opacity-50"
                                                        />
                                                    </td>
                                                    <td className="px-2.5 py-2 whitespace-nowrap text-right font-bold text-gray-900 dark:text-white">
                                                        {formatCurrency(getPayoutSubtotal(item))}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                        <tfoot className="bg-gray-50 dark:bg-gray-700/50">
                                            <tr>
                                                <td colSpan="6" className="px-4 py-4 text-right font-bold text-gray-700 dark:text-gray-300">Total Pengajuan Tahap Ini:</td>
                                                <td className="px-4 py-4 text-right font-bold text-teal-600 dark:text-teal-400 text-lg">
                                                    {formatCurrency(items.filter(i => i.is_selected).reduce((sum, item) => sum + getPayoutSubtotal(item), 0))}
                                                </td>
                                            </tr>
                                        </tfoot>
                                    </table>
                                </div>
                            </div>
                        )}

                        <div className="flex justify-end pt-6 border-t border-gray-100 dark:border-gray-700 mt-6 gap-3">
                            <button
                                type="button"
                                onClick={() => setIsCreateModalOpen(false)}
                                className="px-6 py-2.5 rounded-lg border border-gray-300 text-gray-700 dark:text-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700 transition font-bold"
                            >
                                Batal
                            </button>
                            <button
                                type="submit"
                                disabled={!selectedHeaderId || items.filter(i => i.is_selected).length === 0}
                                className={`inline-flex items-center gap-2 px-6 py-2.5 rounded-lg text-white font-bold transition-all shadow-md ${(!selectedHeaderId || items.filter(i => i.is_selected).length === 0) ? 'bg-gray-400 cursor-not-allowed' : 'bg-teal-600 hover:bg-teal-700 hover:shadow-lg active:scale-95'}`}
                            >
                                <Save size={18} />
                                Ajukan Pencairan Dana
                            </button>
                        </div>
                    </form>
                </div>
            </Modal>
        </AuthenticatedLayout>
    );
}
