/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

const initialState = {
    diagram: null,
    filename: '',
    errors: {},
    // See setEditorSaving
    saving: 'saved'
};

const editor = (state = initialState, action) => {
    switch (action.type) {
        case 'SET_EDITOR_DIAGRAM':
            return {
                ...state,
                diagram: action.diagram,
                filename: (action.filename || ''),
                // Those of another story mean nothing here
                errors: action.diagram === state.diagram ? state.errors : initialState.errors,
                saving: 'saved'
            };
        case 'SET_EDITOR_FILENAME':
            return { ...state, filename: (action.filename || '') };
        case 'SET_EDITOR_SAVING':
            return { ...state, saving: action.saving };
        case 'SET_DIAGRAM_ERRORS':
            return { ...state, errors: action.errors };
        default:
            return state
    }
};

export default editor;
