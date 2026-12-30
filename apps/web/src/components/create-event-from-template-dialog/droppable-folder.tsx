import {
  useDeleteFolderMutation,
  useUpdateFolderMutation,
} from '@/api/event-template-folder';
import { m } from '@/paraglide/messages';
import { useDroppable } from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ChevronDown,
  ChevronRight,
  Edit,
  Folder,
  FolderOpen,
  GripVertical,
  MoreVertical,
  Trash,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { EventTemplate, EventTemplateFolder } from '@openathlete/shared';

import { ConfirmAction } from '../confirm-action';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import {
  DraggableType,
  DroppableType,
  getFolderContentDropZoneId,
  getFolderId,
  getTemplateId,
} from './dnd-types';
import { DraggableTemplate } from './draggable-template';
import { FolderDialog } from './folder-dialog';
import { FolderExpansion } from './folder-expansion';

type Props = {
  folder: EventTemplateFolder;
  templates: EventTemplate[];
  childFolders: EventTemplateFolder[];
  onCreate: (template: EventTemplate) => void;
  onEdit: (template: EventTemplate) => void;
  /** Plans a template for several athletes; absent without athletes */
  onPlanForAthletes?: (template: EventTemplate) => void;
  /** Copies a template into a club's library; absent without one */
  onShareToClub?: (template: EventTemplate) => void;
  /** A club library its assistant uses but does not change */
  readOnly?: boolean;
  refetchFolders: () => void;
  depth?: number;
  activeId?: string | null;
  allFolders: EventTemplateFolder[];
  showUseButton?: boolean;
  /** Shared open state, for a library that opens or closes every folder */
  expansion?: FolderExpansion;
};

export function DroppableFolder({
  folder,
  templates,
  childFolders,
  onCreate,
  onEdit,
  onPlanForAthletes,
  onShareToClub,
  readOnly = false,
  refetchFolders,
  depth = 0,
  activeId,
  allFolders,
  showUseButton = true,
  expansion,
}: Props) {
  const folderId = folder.eventTemplateFolderId;
  const [ownExpanded, setOwnExpanded] = useState(true);
  const isExpanded = expansion ? expansion.isExpanded(folderId) : ownExpanded;
  const setIsExpanded = useCallback(
    (expanded: boolean) =>
      expansion
        ? expansion.setExpanded(folderId, expanded)
        : setOwnExpanded(expanded),
    [expansion, folderId],
  );
  const [renameFolderDialogOpen, setRenameFolderDialogOpen] = useState(false);
  const [deleteFolderDialogOpen, setDeleteFolderDialogOpen] = useState(false);
  const deleteFolderMutation = useDeleteFolderMutation();
  const updateFolderMutation = useUpdateFolderMutation();

  // Auto-expand when dragging over
  const { setNodeRef: setContentDropRef, isOver: isOverContent } = useDroppable(
    {
      id: getFolderContentDropZoneId(folder),
      data: {
        type: DroppableType.FOLDER_CONTENT,
        folderId: folder.eventTemplateFolderId,
        folder,
      },
    },
  );

  // Separate droppable for empty folder zone
  const { setNodeRef: setEmptyDropRef, isOver: isOverEmpty } = useDroppable({
    id: `${getFolderContentDropZoneId(folder)}-empty`,
    data: {
      type: DroppableType.FOLDER_CONTENT,
      folderId: folder.eventTemplateFolderId,
      folder,
    },
  });

  const sortableFolder = useSortable({
    id: getFolderId(folder),
    data: {
      type: DraggableType.FOLDER,
      folder,
    },
  });

  // Auto-expand when dragging over folder content
  useEffect(() => {
    if ((isOverContent || isOverEmpty) && !isExpanded) {
      const timer = setTimeout(() => {
        setIsExpanded(true);
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [isOverContent, isOverEmpty, isExpanded, setIsExpanded]);

  const handleDeleteFolder = () => {
    deleteFolderMutation.mutate(folder.eventTemplateFolderId, {
      onSuccess: () => {
        toast.success(m.folder_deleted_successfully());
        setDeleteFolderDialogOpen(false);
        refetchFolders();
      },
    });
  };

  const handleRenameFolder = (name: string, color: string) => {
    updateFolderMutation.mutate(
      {
        folderId: folder.eventTemplateFolderId,
        body: { name, color },
      },
      {
        onSuccess: () => {
          toast.success(m.folder_renamed_successfully());
          setRenameFolderDialogOpen(false);
          refetchFolders();
        },
      },
    );
  };

  const folderStyle = {
    transform: CSS.Transform.toString(sortableFolder.transform),
    transition: sortableFolder.transition,
    opacity: sortableFolder.isDragging ? 0.4 : 1,
    marginLeft: `${depth * 24}px`,
  };

  // Filter templates that belong directly to this folder
  const directTemplates = templates.filter(
    (t) => t.folderId === folder.eventTemplateFolderId,
  );

  const totalItems = directTemplates.length + childFolders.length;

  // Combine templates and folders for sorting
  const sortableItems = [
    ...childFolders.map((f) => getFolderId(f)),
    ...directTemplates.map((t) => getTemplateId(t)),
  ];

  return (
    <div className="mb-2" ref={sortableFolder.setNodeRef} style={folderStyle}>
      {/* Folder Header */}
      <div
        ref={setContentDropRef}
        className={`
          group flex items-center gap-2 p-2 rounded-lg border max-md:border-0 max-md:p-0
          transition-all duration-200
          ${
            sortableFolder.isDragging
              ? 'border-primary shadow-lg scale-105 cursor-grabbing'
              : 'border-border hover:border-border/80'
          }
          ${
            isOverContent || isOverEmpty
              ? 'bg-primary/10 border-primary border-2 shadow-md'
              : 'bg-muted/30 hover:bg-muted/50'
          }
        `}
      >
        <button
          className="
            cursor-grab active:cursor-grabbing
            hover:bg-muted p-1.5 rounded
            transition-colors opacity-0 group-hover:opacity-100 max-md:hidden
          "
          {...sortableFolder.attributes}
          {...sortableFolder.listeners}
        >
          <GripVertical className="h-4 w-4 text-muted-foreground" />
        </button>

        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 flex-shrink-0 max-md:size-11"
          onClick={() => setIsExpanded(!isExpanded)}
          aria-expanded={isExpanded}
          aria-label={folder.name}
          data-folder-toggle
        >
          {isExpanded ? (
            <ChevronDown className="h-4 w-4" />
          ) : (
            <ChevronRight className="h-4 w-4" />
          )}
        </Button>

        {isExpanded ? (
          <FolderOpen
            className="h-4 w-4 flex-shrink-0 transition-all"
            style={{ color: folder.color || '#6366f1' }}
          />
        ) : (
          <Folder
            className="h-4 w-4 flex-shrink-0 transition-all"
            style={{ color: folder.color || '#6366f1' }}
          />
        )}

        <span className="font-medium flex-1 truncate" title={folder.name}>
          {folder.name}
        </span>

        {!readOnly && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 ml-auto flex-shrink-0 max-md:size-11"
                aria-label={m.actions()}
              >
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onClick={() => setRenameFolderDialogOpen(true)}>
                <Edit className="h-4 w-4 mr-2" />
                {m.rename()}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setDeleteFolderDialogOpen(true)}
                className="text-red-600"
              >
                <Trash className="h-4 w-4 mr-2" />
                {m.delete_()}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Folder Content */}
      {isExpanded && (
        <div className="mt-2 space-y-2">
          <SortableContext
            items={sortableItems}
            strategy={verticalListSortingStrategy}
          >
            {/* Child folders */}
            {childFolders.map((childFolder) => (
              <DroppableFolder
                key={childFolder.eventTemplateFolderId}
                folder={childFolder}
                templates={templates}
                childFolders={allFolders.filter(
                  (f) => f.parentFolderId === childFolder.eventTemplateFolderId,
                )}
                onCreate={onCreate}
                onEdit={onEdit}
                onPlanForAthletes={onPlanForAthletes}
                onShareToClub={onShareToClub}
                readOnly={readOnly}
                refetchFolders={refetchFolders}
                depth={depth + 1}
                activeId={activeId}
                allFolders={allFolders}
                showUseButton={showUseButton}
                expansion={expansion}
              />
            ))}

            {/* Templates */}
            {directTemplates.map((template) => (
              <DraggableTemplate
                key={template.eventTemplateId}
                template={template}
                onCreate={() => onCreate(template)}
                onEdit={() => onEdit(template)}
                onPlanForAthletes={
                  onPlanForAthletes && (() => onPlanForAthletes(template))
                }
                onShareToClub={onShareToClub && (() => onShareToClub(template))}
                readOnly={readOnly}
                depth={depth + 1}
                showUseButton={showUseButton}
              />
            ))}

            {/* Empty state */}
            {totalItems === 0 && (
              <div
                ref={setEmptyDropRef}
                className={`
                  text-sm text-muted-foreground/70 italic p-4 ml-6
                  border-2 border-dashed rounded-lg
                  transition-colors cursor-pointer
                  ${isOverEmpty || isOverContent ? 'bg-blue-50 border-blue-300' : 'border-gray-200 hover:border-gray-300'}
                `}
              >
                {isOverEmpty || isOverContent
                  ? m.drop_here_to_add_to_folder()
                  : m.empty_folder_drag_items()}
              </div>
            )}
          </SortableContext>
        </div>
      )}

      <FolderDialog
        open={renameFolderDialogOpen}
        onClose={() => setRenameFolderDialogOpen(false)}
        onConfirm={handleRenameFolder}
        initialName={folder.name}
        initialColor={folder.color || '#6366f1'}
        title={m.rename_folder()}
        confirmText={m.rename()}
        isLoading={updateFolderMutation.isPending}
      />

      <ConfirmAction
        open={deleteFolderDialogOpen}
        onClose={() => setDeleteFolderDialogOpen(false)}
        onConfirm={handleDeleteFolder}
        title={m.delete_folder()}
        message={m.confirm_delete_folder()}
        isLoading={deleteFolderMutation.isPending}
      />
    </div>
  );
}
