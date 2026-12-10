BEGIN;

ALTER TABLE public.sifa_learning_materials
DROP CONSTRAINT sifa_learning_materials_material_type_check,
DROP CONSTRAINT sifa_learning_materials_byte_size_check;

ALTER TABLE public.sifa_learning_materials
ADD CONSTRAINT sifa_learning_materials_material_type_check
CHECK (
    material_type IN (
        'book',
        'lesson',
        'assignment',
        'announcement',
        'video',
        'audio',
        'spreadsheet',
        'presentation',
        'image',
        'practice_package'
    )
),
ADD CONSTRAINT sifa_learning_materials_byte_size_check
CHECK (
    byte_size > 0
    AND byte_size <= CASE
        WHEN material_type = 'video' THEN 52428800
        WHEN material_type = 'image' THEN 10485760
        ELSE 20971520
    END
);

COMMIT;
