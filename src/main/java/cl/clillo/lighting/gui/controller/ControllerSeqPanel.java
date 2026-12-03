package cl.clillo.lighting.gui.controller;

import cl.clillo.lighting.executor.IOS2LEventListener;
import cl.clillo.lighting.external.virtualdj.OS2LServer;
import cl.clillo.lighting.external.virtualdj.VDJBMPEvent;
import cl.clillo.lighting.model.QLCEfx;
import cl.clillo.lighting.model.QLCScene;
import cl.clillo.lighting.model.QLCSequence;
import cl.clillo.lighting.model.Show;
import cl.clillo.lighting.model.ShowCollection;
import lombok.extern.slf4j.Slf4j;

import javax.swing.BorderFactory;
import javax.swing.JButton;
import javax.swing.JPanel;
import javax.swing.JRadioButton;
import javax.swing.JTextArea;
import javax.swing.SwingUtilities;
import java.awt.Color;
import java.awt.Insets;
import java.awt.event.ActionEvent;
import java.awt.event.ActionListener;
import java.awt.event.ItemEvent;
import java.util.ArrayDeque;
import java.util.Deque;

@Slf4j
public class ControllerSeqPanel extends JPanel implements ActionListener, VDJBMPEvent {

    private final RunOrderTypePicker runOrderTypePicker = new RunOrderTypePicker();

    private final JRadioButton autoTime = new JRadioButton("Auto (VirtualDJ / local)");
    private final JRadioButton universalTime = new JRadioButton("Universal Time");
    private final JRadioButton beatD4 = new JRadioButton("Beat / 4");
    private final JRadioButton beatD2 = new JRadioButton("Beat / 2");
    private final JRadioButton beatX1 = new JRadioButton("Beat x 1");
    private final JRadioButton beatX2 = new JRadioButton("Beat x 2");
    private final JRadioButton beatX4 = new JRadioButton("Beat x 4");
    private final JRadioButton beatX8 = new JRadioButton("Beat x 8");
    private final JRadioButton beatX16 = new JRadioButton("Beat x 16");


    private ChangeDirectionRunOrderListener changeDirectionRunOrderListener;
    private final JButton btnSave = new JButton();
    private final JButton btnEdit = new JButton();

    private Show showSelected;
    private boolean updatingClock;

    private PositionAdjustable positionAdjustable;
    private static final int MAX_MESSAGES = 5;

    private final JTextArea txtCommands = new JTextArea();
    private final Deque<String> lastMessages = new ArrayDeque<>();

    public ControllerSeqPanel(final String fixtureGroupName) {
        setLayout(null);
       // final Label lblTittle = new Label(fixtureGroupName);
      //  lblTittle.setBounds(10, 10, 60, 40);
     //   this.add(lblTittle);

        runOrderTypePicker.setBounds(10,100,200,130);
        this.add(runOrderTypePicker);

        autoTime.setBounds(10,250,200,30);
        universalTime.setBounds(10,280,140,30);
        beatD4.setBounds(10,310,140,30);
        beatD2.setBounds(10,340,140,30);
        beatX1.setBounds(10,370,140,30);
        beatX2.setBounds(10,400,140,30);
        beatX4.setBounds(10,430,140,30);
        beatX8.setBounds(10,460,140,30);
        beatX16.setBounds(10,490,140,30);

        addToButtonGroup(this, autoTime, universalTime, beatD4, beatD2, beatX1, beatX2, beatX4, beatX8, beatX16);

        autoTime.setSelected(true);
        runOrderTypePicker.setVisible(false);

        btnSave.setText("Save");
        btnSave.setBounds(10, 530, 120, 20);
        btnEdit.setText("Edit");
        btnEdit.setBounds(10, 570, 120, 20);
        this.add(btnSave);
        this.add(btnEdit);
        btnSave.addActionListener(this);
        btnEdit.addActionListener(this);

        txtCommands.setEditable(false);
        txtCommands.setFocusable(false);
        txtCommands.setFont(txtCommands.getFont().deriveFont(11f));
        txtCommands.setBorder(BorderFactory.createCompoundBorder(
                BorderFactory.createLineBorder(Color.GRAY), BorderFactory.createEmptyBorder(2, 4, 2, 4)));
        final Insets insets = txtCommands.getInsets();
        final int lineHeight = txtCommands.getFontMetrics(txtCommands.getFont()).getHeight();
        txtCommands.setBounds(10, 10, 180, MAX_MESSAGES * lineHeight + insets.top + insets.bottom);

        this.add(txtCommands);
        OS2LServer.getInstance().addListener(this);
    }

    public void setChangeDirectionRunOrderListener(ChangeDirectionRunOrderListener changeDirectionRunOrderListener) {
        this.changeDirectionRunOrderListener = changeDirectionRunOrderListener;
    }

    public void setShowSelected(final Show showSelected) {
        this.showSelected = showSelected;

        updatingClock = true;
        try {
            var type = showSelected == null ? null : showSelected.getVdjType();
            switch (type == null ? IOS2LEventListener.Type.AUTO : type) {
                case AUTO -> autoTime.setSelected(true);
                case UNIVERSAL -> universalTime.setSelected(true);
                case BEAT_X_1 -> beatX1.setSelected(true);
                case BEAT_X_2 -> beatX2.setSelected(true);
                case BEAT_X_4 -> beatX4.setSelected(true);
                case BEAT_X_8 -> beatX8.setSelected(true);
                case BEAT_X_16 -> beatX16.setSelected(true);
                case BEAT_D_2 -> beatD2.setSelected(true);
                case BEAT_D_4 -> beatD4.setSelected(true);
            }
        } finally {
            updatingClock = false;
        }

        try{
            runOrderTypePicker.setVisible(true);
            runOrderTypePicker.selectShow(showSelected);
        }catch (Exception e) {
            runOrderTypePicker.setVisible(false);
        }
    }

    private void addToButtonGroup(final JPanel panelDimmers, final JRadioButton... buttons){
        javax.swing.ButtonGroup bg = new javax.swing.ButtonGroup();
        for (JRadioButton rb: buttons) {
            bg.add(rb);
            rb.addItemListener(event -> {
                if (event.getStateChange() == ItemEvent.SELECTED) selectClock();
            });
            panelDimmers.add(rb);
        }

    }

    @Override
    public void actionPerformed(ActionEvent e) {
        if (e.getSource().equals(btnSave))
            save();

        if (e.getSource().equals(btnEdit)) {
            editScene();
            editEFX();
        }

    }

    private void save(){
        if (showSelected==null || !(showSelected.getFunction() instanceof QLCSequence))
            return;

        final QLCSequence sequence = showSelected.getFunction();
        final String dir = ShowCollection.getInstance().getDirectory(sequence);
        sequence.writeToConfigFile(dir);
    }

    private void editScene(){
        if (showSelected==null ||  !(showSelected.getFunction() instanceof QLCScene))
            return;

        final QLCScene scene = showSelected.getFunction();
        if (scene.getQlcEfxScene()==null)
            return;

        EFXMConfigureJFrame efxmConfigureJFrame = new EFXMConfigureJFrame(showSelected);
        efxmConfigureJFrame.start();

        positionAdjustable = efxmConfigureJFrame.getEfxmConfigureMainPanel().getPositionAdjustable();
    }


    private void editEFX(){
        if (showSelected==null ||  !(showSelected.getFunction() instanceof QLCEfx))
            return;

        EFXMConfigureJFrame efxmConfigureJFrame = new EFXMConfigureJFrame(showSelected);
        efxmConfigureJFrame.start();

        positionAdjustable = null;
    }

    public PositionAdjustable getPositionAdjustable() {
        return positionAdjustable;
    }

    private void selectClock() {
        if (!updatingClock && changeDirectionRunOrderListener!=null)
            changeDirectionRunOrderListener.change(runOrderTypePicker.getRunOrderSelected(),
                    runOrderTypePicker.getDirectionSelected(), getType(), runOrderTypePicker.getSpeedSelected());

    }

    private IOS2LEventListener.Type getType(){
        if (universalTime.isSelected())
            return IOS2LEventListener.Type.UNIVERSAL;

        if (beatX1.isSelected())
            return IOS2LEventListener.Type.BEAT_X_1;

        if (beatX2.isSelected())
            return IOS2LEventListener.Type.BEAT_X_2;

        if (beatX4.isSelected())
            return IOS2LEventListener.Type.BEAT_X_4;

        if (beatX8.isSelected())
            return IOS2LEventListener.Type.BEAT_X_8;

        if (beatX16.isSelected())
            return IOS2LEventListener.Type.BEAT_X_16;

        if (beatD2.isSelected())
            return IOS2LEventListener.Type.BEAT_D_2;

        if (beatD4.isSelected())
            return IOS2LEventListener.Type.BEAT_D_4;

        return IOS2LEventListener.Type.AUTO;
    }

    @Override
    public void beat(boolean change, int pos, double bpm, double strength) {

    }

    @Override
    public void remoteIp(String ip) {

    }

    @Override
    public void command(int id, int param) {
        addMessage(id+"\t"+param);
    }

    @Override
    public void button(String name, String state) {
        addMessage(name);
    }

    private void addMessage(final String message) {
        SwingUtilities.invokeLater(() -> {
            lastMessages.addFirst(message);
            while (lastMessages.size() > MAX_MESSAGES)
                lastMessages.removeLast();
            txtCommands.setText(String.join("\n", lastMessages));
            txtCommands.setCaretPosition(0);
        });
    }

    @Override
    public void beat(int beat) {

    }

    @Override
    public void beat() {

    }

    @Override
    public void beatX2() {

    }

    @Override
    public void beatX2(int beat) {

    }

    @Override
    public void beatX4() {

    }

    @Override
    public void beatX4(int beat) {

    }

    @Override
    public void beatX8() {

    }

    @Override
    public void beatX8(int beat) {

    }

    @Override
    public void beatX16() {

    }

    @Override
    public void beatD2() {

    }

    @Override
    public void beatD4() {

    }
}
