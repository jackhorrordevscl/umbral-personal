import { useState, useRef, type KeyboardEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Upload, Download, Trash2, FileText, Image,
  BookOpen, File, Search, X, Plus, AlertCircle, Pencil, ExternalLink,
} from 'lucide-react';
import api from '../api/client';
import Modal from '../components/ui/Modal';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import EmptyState from '../components/ui/EmptyState';
import ErrorBanner from '../components/ui/ErrorBanner';
import { getApiErrorMessage } from '../utils/api-error';
import { downloadBlob } from '../utils/download';
import { activateOnKey } from '../utils/activate-on-key';

const CATEGORIES = [
  { value: '', label: 'Todos' },
  { value: 'LIBRO', label: 'Libros' },
  { value: 'PLANTILLA', label: 'Plantillas' },
  { value: 'IMAGEN', label: 'Imágenes' },
  { value: 'FORMULARIO', label: 'Formularios' },
  { value: 'PROTOCOLO', label: 'Protocolos' },
  { value: 'GENERAL', label: 'General' },
];

const ALLOWED_EXTENSIONS = [
  'PDF', 'DOC', 'DOCX', 'XLS', 'XLSX', 'PPT', 'PPTX',
  'JPG', 'PNG', 'GIF', 'WEBP', 'TXT', 'ZIP',
];

const categoryIcon = (cat: string) => {
  switch (cat) {
    case 'LIBRO': return <BookOpen className="w-5 h-5 text-indigo-500 dark:text-indigo-400" />;
    case 'IMAGEN': return <Image className="w-5 h-5 text-pink-500" />;
    case 'PLANTILLA': return <FileText className="w-5 h-5 text-green-500 dark:text-green-400" />;
    default: return <File className="w-5 h-5 text-slate-400" />;
  }
};

const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

// Determina si el archivo se puede previsualizar en el browser
const isPreviewable = (mimetype: string) =>
  ['application/pdf', 'image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(mimetype);

const MAX_FILE_SIZE = 50 * 1024 * 1024;
const PREVIEW_URL_TTL_MS = 60_000;
const EMPTY_FORM = { name: '', description: '', category: 'GENERAL', file: null as File | null };

interface SharedFile {
  id: string;
  name: string;
  originalName: string;
  category: string;
  description?: string;
  size: number;
  mimetype: string;
  createdAt: string;
  uploadedBy: { name: string };
}

export default function SharedFilesPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [showUpload, setShowUpload] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [fileToDelete, setFileToDelete] = useState<SharedFile | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState(EMPTY_FORM);

  // Edit modal state
  const [editingFile, setEditingFile] = useState<SharedFile | null>(null);
  const [editForm, setEditForm] = useState({ name: '', description: '', category: '' });
  const [editError, setEditError] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  const { data: files = [], isLoading, isError: filesError } = useQuery<SharedFile[]>({
    queryKey: ['shared-files', category],
    queryFn: () =>
      api.get(`/shared-files${category ? `?category=${category}` : ''}`).then(r => r.data),
  });

  // Un fetch fallido no debe verse igual que "sin archivos" -- se avisa con
  // el mismo banner que ya usan las acciones de descarga/borrado (issue #23).
  const displayError = error || (filesError ? 'No se pudo cargar el repositorio de archivos. Reintenta más tarde.' : '');

  const closeUpload = () => {
    setShowUpload(false);
    setForm(EMPTY_FORM);
    setUploadError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError('');
    if (!form.file) { setUploadError('Selecciona un archivo'); return; }
    const extension = form.file.name.split('.').pop()?.toUpperCase() ?? '';
    if (!ALLOWED_EXTENSIONS.includes(extension)) {
      setUploadError('Formato no admitido. Revisa los formatos permitidos.');
      return;
    }
    if (form.file.size > MAX_FILE_SIZE) {
      setUploadError('El archivo supera el máximo de 50 MB');
      return;
    }
    if (!form.name.trim()) { setUploadError('Ingresa un nombre'); return; }

    const fd = new FormData();
    fd.append('file', form.file);
    fd.append('name', form.name.trim());
    fd.append('description', form.description);
    fd.append('category', form.category);

    try {
      setUploading(true);
      await api.post('/shared-files/upload', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      closeUpload();
      queryClient.invalidateQueries({ queryKey: ['shared-files'] });
    } catch (e) {
      setUploadError(getApiErrorMessage(e, 'Error al subir el archivo. Intenta nuevamente.'));
    } finally {
      setUploading(false);
    }
  };

  const handlePreview = async (file: SharedFile) => {
    if (!isPreviewable(file.mimetype)) {
      await handleDownload(file);
      return;
    }
    try {
      const res = await api.get(`/shared-files/${file.id}/download`, {
        responseType: 'blob',
      });
      const blob = new Blob([res.data], { type: file.mimetype });
      const url = window.URL.createObjectURL(blob);
      // La pestaña nueva necesita el blob URL un rato; se revoca después.
      window.open(url, '_blank');
      setTimeout(() => window.URL.revokeObjectURL(url), PREVIEW_URL_TTL_MS);
    } catch (e) {
      setError(getApiErrorMessage(e, 'Error al abrir el archivo'));
    }
  };

  const handleDownload = async (file: SharedFile) => {
    try {
      const res = await api.get(`/shared-files/${file.id}/download`, {
        responseType: 'blob',
      });
      downloadBlob(new Blob([res.data]), file.originalName);
    } catch (e) {
      setError(getApiErrorMessage(e, 'Error al descargar el archivo'));
    }
  };

  const handleConfirmDelete = async () => {
    if (!fileToDelete) return;
    const id = fileToDelete.id;
    setFileToDelete(null);
    try {
      await api.delete(`/shared-files/${id}`);
      queryClient.invalidateQueries({ queryKey: ['shared-files'] });
    } catch (e) {
      setError(getApiErrorMessage(e, 'Error al eliminar'));
    }
  };

  const handleOpenEdit = (file: SharedFile) => {
    setEditingFile(file);
    setEditForm({ name: file.name, description: file.description ?? '', category: file.category });
    setEditError('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFile) return;
    if (!editForm.name.trim()) { setEditError('El nombre es obligatorio'); return; }
    setEditSaving(true);
    setEditError('');
    try {
      await api.patch(`/shared-files/${editingFile.id}`, {
        name: editForm.name.trim(),
        description: editForm.description,
        category: editForm.category,
      });
      queryClient.invalidateQueries({ queryKey: ['shared-files'] });
      setEditingFile(null);
    } catch (e) {
      setEditError(getApiErrorMessage(e, 'Error al guardar'));
    } finally {
      setEditSaving(false);
    }
  };

  const filtered = files.filter(f =>
    f.name.toLowerCase().includes(search.toLowerCase()) ||
    f.uploadedBy?.name?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="p-4 sm:p-8 max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Repositorio de Archivos</h1>
          <p className="text-slate-500 text-sm mt-1">Tus plantillas, formularios y protocolos</p>
        </div>
        <button
          onClick={() => { setShowUpload(true); setUploadError(''); }}
          className="btn-primary flex items-center gap-2"
        >
          <Plus className="w-4 h-4" /> Subir archivo
        </button>
      </div>

      {displayError && (
        <ErrorBanner
          className="mb-4"
          message={displayError}
          onDismiss={error ? () => setError('') : undefined}
        />
      )}

      <div className="flex flex-wrap gap-3 mb-6">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Buscar archivos..."
            aria-label="Buscar archivos"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="input-field pl-9"
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          {CATEGORIES.map(c => (
            <button
              key={c.value}
              onClick={() => setCategory(c.value)}
              aria-pressed={category === c.value}
              className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors ${
                category === c.value
                  ? 'bg-sage-600 text-white border-sage-600'
                  : 'bg-surface text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="text-center py-16 text-slate-500">Cargando archivos...</div>
      ) : filtered.length === 0 ? (
        <EmptyState
          className="py-16"
          icon={<File className="w-12 h-12 opacity-30" />}
          message={
            search.trim()
              ? `Sin resultados para "${search.trim()}"`
              : 'No hay archivos en esta categoría'
          }
        />
      ) : (
        <div className="grid gap-3">
          {filtered.map(file => (
            <div key={file.id} className="card p-4 flex items-center gap-4 hover:shadow-md transition-shadow">
              <div className="shrink-0">{categoryIcon(file.category)}</div>
              <div
                role="button"
                tabIndex={0}
                className="flex-1 min-w-0 cursor-pointer"
                onClick={() => handlePreview(file)}
                onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handlePreview(file);
                  }
                }}
                title={isPreviewable(file.mimetype) ? 'Clic para abrir en nueva pestaña' : 'Clic para descargar'}
              >
                <p className="font-medium text-slate-800 truncate hover:text-sage-600 dark:hover:text-sage-400 transition-colors flex items-center gap-1">
                  {file.name}
                  {isPreviewable(file.mimetype) && (
                    <ExternalLink className="w-3 h-3 text-slate-300 inline shrink-0" />
                  )}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {file.originalName} · {formatSize(file.size)}
                </p>
                {file.description && (
                  <p className="text-xs text-slate-500 mt-1 truncate">{file.description}</p>
                )}
              </div>
              <span className="hidden sm:inline text-xs bg-slate-100 text-slate-500 px-2 py-1 rounded-full shrink-0">
                {CATEGORIES.find(c => c.value === file.category)?.label ?? file.category}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button onClick={() => handleOpenEdit(file)}
                  className="p-2 rounded-lg hover:bg-blue-50 text-blue-400 transition-colors" title="Editar"
                  aria-label={`Editar ${file.name}`}>
                  <Pencil className="w-4 h-4" />
                </button>
                <button onClick={() => handleDownload(file)}
                  className="p-2 rounded-lg hover:bg-sage-50 text-sage-600 dark:text-sage-400 transition-colors" title="Descargar"
                  aria-label={`Descargar ${file.name}`}>
                  <Download className="w-4 h-4" />
                </button>
                <button onClick={() => setFileToDelete(file)}
                  className="p-2 rounded-lg hover:bg-red-50 text-red-500 dark:text-red-400 transition-colors" title="Eliminar"
                  aria-label={`Eliminar ${file.name}`}>
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal subir archivo */}
      {showUpload && (
        <Modal
          onClose={closeUpload}
          labelledBy="upload-file-title"
          className="max-w-md p-6"
        >
            <div className="flex justify-between items-center mb-4">
              <h2 id="upload-file-title" className="text-lg font-semibold text-slate-800">
                Subir archivo
              </h2>
              <button onClick={closeUpload} aria-label="Cerrar">
                <X className="w-5 h-5 text-slate-400 hover:text-slate-600" />
              </button>
            </div>

            <form onSubmit={handleUpload}>
            <div
              className="border-2 border-dashed border-slate-200 rounded-xl p-6 text-center cursor-pointer hover:border-sage-300 transition-colors mb-4"
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => activateOnKey(() => fileInputRef.current?.click())(e)}
            >
              {form.file ? (
                <p className="text-sm text-sage-600 dark:text-sage-400 font-medium">{form.file.name}</p>
              ) : (
                <>
                  <Upload className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                  <p className="text-sm text-slate-500">Haz clic para seleccionar un archivo</p>
                  <p className="text-xs text-slate-500 mt-1">Máx. 50 MB</p>
                </>
              )}
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={e => {
                  const f = e.target.files?.[0];
                  if (f) setForm(prev => ({
                    ...prev,
                    file: f,
                    // Pre-rellenar nombre con el nombre del archivo sin extensión
                    name: prev.name || f.name.replace(/\.[^/.]+$/, ''),
                  }));
                }}
              />
            </div>

            {/* Formatos admitidos */}
            <div className="bg-slate-50 rounded-lg px-3 py-2 mb-4">
              <p className="text-xs text-slate-500 font-medium mb-1">Formatos admitidos:</p>
              <div className="flex flex-wrap gap-1">
                {ALLOWED_EXTENSIONS.map(ext => (
                  <span key={ext} className="text-xs bg-surface border border-slate-200 text-slate-600 px-1.5 py-0.5 rounded-sm">
                    .{ext.toLowerCase()}
                  </span>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label htmlFor="upload-name" className="block text-xs font-medium text-slate-600 mb-1">
                  Nombre del archivo <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <input
                  id="upload-name"
                  type="text"
                  placeholder="Ej: Protocolo de atención 2026"
                  value={form.name}
                  onChange={e => setForm(prev => ({ ...prev, name: e.target.value }))}
                  className="input-field"
                />
              </div>
              <select
                value={form.category}
                onChange={e => setForm(prev => ({ ...prev, category: e.target.value }))}
                className="input-field"
                aria-label="Categoría del archivo"
              >
                {CATEGORIES.filter(c => c.value).map(c => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
              <textarea
                placeholder="Descripción (opcional)"
                value={form.description}
                onChange={e => setForm(prev => ({ ...prev, description: e.target.value }))}
                rows={2}
                className="input-field resize-none"
                aria-label="Descripción del archivo"
              />
            </div>

            {uploadError && (
              <div className="mt-3 flex items-start gap-2 bg-red-50 border border-red-100 rounded-lg p-3">
                <AlertCircle className="w-4 h-4 text-red-500 dark:text-red-400 shrink-0 mt-0.5" />
                <p className="text-red-600 dark:text-red-400 text-xs">{uploadError}</p>
              </div>
            )}

            <div className="flex gap-3 mt-5">
              <button
                type="button"
                onClick={closeUpload}
                className="btn-secondary flex-1"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={uploading}
                className="btn-primary flex-1 disabled:opacity-50"
              >
                {uploading ? 'Subiendo...' : 'Subir archivo'}
              </button>
            </div>
            </form>
        </Modal>
      )}

      {/* Modal editar archivo */}
      {editingFile && (
        <Modal
          onClose={() => setEditingFile(null)}
          labelledBy="edit-file-title"
          className="max-w-md p-6"
        >
            <div className="flex justify-between items-center mb-4">
              <h2 id="edit-file-title" className="text-lg font-semibold text-slate-800">
                Editar archivo
              </h2>
              <button onClick={() => setEditingFile(null)} aria-label="Cerrar">
                <X className="w-5 h-5 text-slate-400 hover:text-slate-600" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit}>
            <div className="space-y-3">
              <div>
                <label htmlFor="edit-file-name" className="block text-xs font-medium text-slate-600 mb-1">
                  Nombre <span className="text-red-500 dark:text-red-400">*</span>
                </label>
                <input
                  id="edit-file-name"
                  type="text"
                  value={editForm.name}
                  onChange={e => setEditForm(prev => ({ ...prev, name: e.target.value }))}
                  className="input-field"
                />
              </div>
              <div>
                <label htmlFor="edit-file-category" className="block text-xs font-medium text-slate-600 mb-1">Categoría</label>
                <select
                  id="edit-file-category"
                  value={editForm.category}
                  onChange={e => setEditForm(prev => ({ ...prev, category: e.target.value }))}
                  className="input-field"
                >
                  {CATEGORIES.filter(c => c.value).map(c => (
                    <option key={c.value} value={c.value}>{c.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="edit-file-description" className="block text-xs font-medium text-slate-600 mb-1">Descripción</label>
                <textarea
                  id="edit-file-description"
                  value={editForm.description}
                  onChange={e => setEditForm(prev => ({ ...prev, description: e.target.value }))}
                  rows={3}
                  className="input-field resize-none"
                />
              </div>
            </div>

            {editError && (
              <div className="mt-3 flex items-start gap-2 bg-red-50 border border-red-100 rounded-lg p-3">
                <AlertCircle className="w-4 h-4 text-red-500 dark:text-red-400 shrink-0 mt-0.5" />
                <p className="text-red-600 dark:text-red-400 text-xs">{editError}</p>
              </div>
            )}

            <div className="flex gap-3 mt-5">
              <button
                type="button"
                onClick={() => setEditingFile(null)}
                className="btn-secondary flex-1"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="btn-primary flex-1 disabled:opacity-50"
              >
                {editSaving ? 'Guardando...' : 'Guardar cambios'}
              </button>
            </div>
            </form>
        </Modal>
      )}

      {fileToDelete && (
        <ConfirmDialog
          title="Eliminar archivo"
          message={`¿Eliminar "${fileToDelete.name}" del repositorio?`}
          onConfirm={handleConfirmDelete}
          onCancel={() => setFileToDelete(null)}
        />
      )}
    </div>
  );
}