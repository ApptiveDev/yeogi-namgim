import { StyleSheet } from 'react-native';

import { FontFamilies } from '@/constants/fonts';

export const styles = StyleSheet.create({
    container: {
        flex: 1,
    },

    map: {
        flex: 1,
    },

    friendNoteLabel: {
        maxWidth: 280,
        borderRadius: 999,
        backgroundColor: '#000000',
        paddingVertical: 6,
        paddingHorizontal: 10,
    },

    friendNoteLabelText: {
        fontFamily: FontFamilies.notoSansKrRegular,
        fontSize: 11,
        color: '#FFFFFF',
        includeFontPadding: false,
        textAlign: 'center',
    },

    notesStatus: {
        position: 'absolute',
        left: 24,
        right: 24,
        padding: 12,
        borderRadius: 12,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        zIndex: 5,
    },

    notesStatusText: {
        color: '#3B2A20',
        fontSize: 14,
        textAlign: 'center',
    },

    mapSelectorContainer: {
        position: 'absolute',
        flexDirection: 'row',
        gap: 6,
        zIndex: 20,
    },

    mapFilterButton: {
        minHeight: 44,
        paddingVertical: 6,
        justifyContent: 'center',
    },

    mapTagScroll: {
        flex: 1,
        marginHorizontal: -4,
    },

    mapTagRow: {
        gap: 6,
        paddingHorizontal: 4,
    },

    mapFilterChip: {
        borderRadius: 999,
        backgroundColor: '#FFFFFF',
        paddingHorizontal: 14,
        paddingVertical: 8,
        flexDirection: 'row',
        gap: 5,
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: [{ offsetX: 0, offsetY: 2, blurRadius: 4, color: 'rgba(0, 0, 0, 0.12)' }],
    },

    mapFilterChipSelected: {
        backgroundColor: '#0E0E0E',
    },

    mapSelectorLabel: {
        fontFamily: 'NotoSansKR-Bold',
        fontSize: 13,
        lineHeight: 16,
        letterSpacing: -0.3,
        color: '#0E0E0E',
        includeFontPadding: false,
    },

    mapFilterLabelSelected: {
        color: '#FFFFFF',
    },

    mapSelectorShade: {
        ...StyleSheet.absoluteFill,
        borderRadius: 999,
        backgroundColor: '#000000',
    },

    mapSelectorFontFallback: {
        fontFamily: undefined,
        fontWeight: '700',
    },

    mapFilterIcon: {
        width: 14,
        height: 14,
    },

    mapArchiveButton: {
        position: 'absolute',
        zIndex: 20,
        minHeight: 40,
        paddingHorizontal: 16,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        borderRadius: 999,
        borderWidth: 1.5,
        borderColor: '#0E0E0E',
        backgroundColor: '#D6F65A',
        boxShadow: [{ offsetX: 0, offsetY: 2, blurRadius: 8, color: 'rgba(0, 0, 0, 0.12)' }],
    },

    mapArchiveBar: {
        alignItems: 'center',
        minHeight: 48,
        paddingLeft: 14,
        paddingRight: 6,
        borderRadius: 999,
        backgroundColor: '#0E0E0E',
        boxShadow: [{ offsetX: 0, offsetY: 2, blurRadius: 8, color: 'rgba(0, 0, 0, 0.12)' }],
    },

    mapArchiveTitle: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        marginRight: 4,
    },

    mapArchiveLabel: {
        fontSize: 14,
        lineHeight: 17,
        letterSpacing: 0,
    },

    mapFolderIcon: {
        width: 16,
        height: 16,
    },

    mapArchiveFilter: {
        minHeight: 34,
        flexShrink: 1,
        paddingHorizontal: 12,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        borderRadius: 999,
        backgroundColor: '#FFFFFF',
    },

    mapChipAccent: {
        backgroundColor: '#D6F65A',
    },

    mapArchiveFilterLabel: {
        flexShrink: 1,
    },

    mapArchiveFilterIcon: {
        width: 13,
        height: 13,
    },

    mapArchiveClose: {
        width: 36,
        height: 36,
        marginLeft: 'auto',
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#FFFFFF',
    },

    locationButton: {
        position: 'absolute',
        width: 48,
        height: 48,
        borderRadius: 24,

        backgroundColor: '#fff',

        alignItems: 'center',
        justifyContent: 'center',

        shadowColor: '#000',
        shadowOpacity: 0.15,
        shadowRadius: 5,
        shadowOffset: {
            width: 0,
            height: 2,
        },

        elevation: 4,
    },
    
    locationButtonActive: {
        backgroundColor: '#e8f2ff',
    },

    locationIcon: {
        fontSize: 26,
    },

    composeButton: {
        position: 'absolute',
        right: 20,
        bottom: 30,
        width: 64,
        height: 64,
        borderRadius: 32,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: [{
            offsetX: 0,
            offsetY: 6,
            blurRadius: 20,
            spreadDistance: 0,
            color: 'rgba(0, 0, 0, 0.12)',
        }],
    },

    composeButtonPressed: {
        opacity: 0.9,
    },

    composeIcon: {
        width: 14,
        height: 14,
    },
});
