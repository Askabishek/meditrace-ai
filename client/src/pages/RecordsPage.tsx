import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Eye,
  FileImage,
  FileText,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest, fetchProtectedFileBlobUrl } from '../lib/api';
import type { DocumentCategory, ExtractedText, MedicalDocument } from '../types/api';

const CATEGORIES: Array<{ value: DocumentCategory | 'auto'; label: string }> = [
  { value: 'auto', label: 'Auto-Detect Category' },
  { value: 'lab_report', label: 'Lab Report' },
  { value: 'imaging', label: 'Medical Imaging' },
  { value: 'prescription', label: 'Prescription' },
  { value: 'discharge_summary', label: 'Discharge Summary' },
  { value: 'vaccination', label: 'Vaccination Record' },
  { value: 'clinical_note', label: 'Clinical Note' },
  { value: 'other', label: 'Other' },
];

export function RecordsPage() {
  const [documents, setDocuments] = useState<MedicalDocument[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<MedicalDocument | null>(null);
  const [extractedText, setExtractedText] = useState<ExtractedText | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [uploadCategory, setUploadCategory] = useState<DocumentCategory | 'auto'>('auto');
  const [uploading, setUploading] = useState(false);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDocuments = async (selectId?: string) => {
    try {
      setError(null);
      const res = await apiRequest<{ documents: MedicalDocument[] }>('/documents');
      setDocuments(res.documents);
      const target =
        (selectId && res.documents.find((d) => d.id === selectId)) ||
        (selectedDoc && res.documents.find((d) => d.id === selectedDoc.id)) ||
        res.documents[0] ||
        null;
      if (target) {
        await inspectDocument(target);
      } else {
        setSelectedDoc(null);
        setExtractedText(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load medical records.');
    } finally {
      setLoading(false);
    }
  };

  const inspectDocument = async (doc: MedicalDocument) => {
    setSelectedDoc(doc);
    setExtractedText(null);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrlRef.current = null;
      setPreviewUrl(null);
    }
    try {
      const detail = await apiRequest<{
        document: MedicalDocument;
        extractedText: ExtractedText | null;
      }>(`/documents/${doc.id}`);
      setSelectedDoc(detail.document);
      setExtractedText(detail.extractedText);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to inspect document.');
    }
  };

  useEffect(() => {
    void loadDocuments();
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('category', uploadCategory);

      const res = await apiRequest<{
        document: MedicalDocument;
        extractedText: ExtractedText;
      }>('/documents/upload', {
        method: 'POST',
        body: formData,
      });

      await loadDocuments(res.document.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handlePreviewFile = async () => {
    if (!selectedDoc) return;
    setPreviewLoading(true);
    setError(null);
    try {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      const url = await fetchProtectedFileBlobUrl(selectedDoc.id);
      previewUrlRef.current = url;
      setPreviewUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load file preview.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleCategoryChange = async (docId: string, category: DocumentCategory) => {
    try {
      const res = await apiRequest<{ document: MedicalDocument }>(`/documents/${docId}`, {
        method: 'PATCH',
        body: JSON.stringify({ category }),
      });
      setDocuments((prev) => prev.map((d) => (d.id === docId ? res.document : d)));
      if (selectedDoc?.id === docId) setSelectedDoc(res.document);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update category.');
    }
  };

  const handleReanalyze = async () => {
    if (!selectedDoc) return;
    setReanalyzing(true);
    setError(null);
    try {
      const res = await apiRequest<{
        document: MedicalDocument;
        extractedText: ExtractedText;
      }>(`/documents/${selectedDoc.id}/reanalyze`, { method: 'POST' });
      setSelectedDoc(res.document);
      setExtractedText(res.extractedText);
      setDocuments((prev) =>
        prev.map((d) => (d.id === res.document.id ? res.document : d))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Re-analysis failed.');
    } finally {
      setReanalyzing(false);
    }
  };

  const handleDelete = async (docId: string) => {
    try {
      await apiRequest(`/documents/${docId}`, { method: 'DELETE' });
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        previewUrlRef.current = null;
        setPreviewUrl(null);
      }
      await loadDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const filteredDocs = documents.filter((doc) => {
    const matchesCat = categoryFilter === 'all' || doc.category === categoryFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      doc.fileName.toLowerCase().includes(q) ||
      doc.summary.toLowerCase().includes(q);
    return matchesCat && matchesSearch;
  });

  return (
    <div className="space-y-6">
      {/* Header + Upload Controls */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0B1F3A]">Medical Records Vault</h1>
          <p className="text-sm text-slate-500 mt-1">
            Upload PDFs or medical images (PNG, JPEG, WEBP up to 15 MB). Files are stored privately and analyzed for readable text and summaries.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={uploadCategory}
            onChange={(e) => setUploadCategory(e.target.value as DocumentCategory | 'auto')}
            className="px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
          >
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold cursor-pointer transition-colors shadow-xs">
            <Upload className="w-4 h-4" />
            <span>{uploading ? 'Processing...' : 'Upload Record'}</span>
            <input
              type="file"
              accept=".pdf,image/png,image/jpeg,image/webp"
              disabled={uploading}
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Split View */}
      <div className="grid lg:grid-cols-12 gap-6">
        {/* Document List */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search records..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/30"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white text-slate-700"
            >
              <option value="all">All Categories</option>
              {CATEGORIES.filter((c) => c.value !== 'auto').map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <div className="py-12 text-center text-sm text-slate-500">Loading records...</div>
          ) : filteredDocs.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              No matching documents found. Upload a PDF or image above to get started.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[620px] overflow-y-auto pr-1">
              {filteredDocs.map((doc) => {
                const isSelected = selectedDoc?.id === doc.id;
                const isImage = doc.mimeType.startsWith('image/');
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => inspectDocument(doc)}
                    className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-teal-50/70 border-teal-500 shadow-2xs'
                        : 'bg-slate-50/70 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-9 h-9 rounded-lg bg-[#0B1F3A] text-teal-300 flex items-center justify-center shrink-0 mt-0.5">
                        {isImage ? (
                          <FileImage className="w-4 h-4" />
                        ) : (
                          <FileText className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-slate-900 truncate">
                          {doc.fileName}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-slate-500">
                          <span className="px-2 py-0.5 rounded-full bg-white border border-slate-200 font-medium text-slate-700 capitalize">
                            {doc.category.replace('_', ' ')}
                          </span>
                          <span>{Math.max(1, Math.round(doc.sizeBytes / 1024))} KB</span>
                          <span>{new Date(doc.uploadedAt).toLocaleDateString()}</span>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Document Detail & Preview */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6">
          {!selectedDoc ? (
            <div className="h-full min-h-[340px] flex flex-col items-center justify-center text-center text-slate-500">
              <FileText className="w-10 h-10 text-slate-300 mb-2" />
              <p className="text-sm font-medium">Select a medical record to inspect its summary, extracted text, and preview.</p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-slate-200">
                <div className="min-w-0">
                  <h2 className="text-lg font-bold text-[#0B1F3A] break-all">
                    {selectedDoc.fileName}
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Uploaded {new Date(selectedDoc.uploadedAt).toLocaleString()} • {selectedDoc.mimeType}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    value={selectedDoc.category}
                    onChange={(e) =>
                      handleCategoryChange(selectedDoc.id, e.target.value as DocumentCategory)
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-medium bg-white"
                  >
                    {CATEGORIES.filter((c) => c.value !== 'auto').map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={handlePreviewFile}
                    disabled={previewLoading}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B1F3A] hover:bg-[#13325C] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{previewLoading ? 'Loading...' : 'Preview File'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleReanalyze}
                    disabled={reanalyzing}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${reanalyzing ? 'animate-spin' : ''}`} />
                    <span>Re-analyze</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDelete(selectedDoc.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>

              {/* AI Summary */}
              <div className="p-4 rounded-xl bg-teal-50/70 border border-teal-200 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-teal-800">
                  <Sparkles className="w-4 h-4" />
                  <span>Report Summary</span>
                </div>
                <p className="text-sm text-slate-800 leading-relaxed">{selectedDoc.summary}</p>
                {selectedDoc.keyFindings.length > 0 && (
                  <ul className="pt-2 space-y-1 text-xs text-slate-700 list-disc pl-5">
                    {selectedDoc.keyFindings.map((finding, idx) => (
                      <li key={idx}>{finding}</li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Authenticated Inline Preview */}
              {previewUrl && (
                <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-100">
                  <div className="px-3.5 py-2 bg-slate-200/70 text-xs font-semibold text-slate-700 flex items-center justify-between">
                    <span>Private Document Preview</span>
                    <button
                      type="button"
                      onClick={() => {
                        URL.revokeObjectURL(previewUrl);
                        previewUrlRef.current = null;
                        setPreviewUrl(null);
                      }}
                      className="text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Close preview
                    </button>
                  </div>
                  {selectedDoc.mimeType === 'application/pdf' ? (
                    <iframe
                      src={previewUrl}
                      title={selectedDoc.fileName}
                      className="w-full h-96 bg-white"
                    />
                  ) : (
                    <img
                      src={previewUrl}
                      alt={selectedDoc.fileName}
                      className="max-h-96 mx-auto object-contain p-2"
                    />
                  )}
                </div>
              )}

              {/* Extracted Text */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                    Extracted Readable Text
                  </h3>
                  {extractedText && (
                    <span className="text-[11px] text-slate-500">
                      Method: {extractedText.extractionMethod} • {extractedText.pageCount} page(s)
                    </span>
                  )}
                </div>
                <pre className="p-4 rounded-xl bg-slate-900 text-slate-100 text-xs leading-relaxed whitespace-pre-wrap max-h-72 overflow-y-auto font-mono">
                  {extractedText?.rawText || 'No extracted text stored.'}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
