// The Java class that gives CTRE's drivetrain, see tuner-swerve-drivetrain.ts, the substates of the editor. It is the same in
// all projects. What a project chooses is in the file that swerve.ts writes. See docs/PLAN.md, Phase 8, for how it was tried.
export const SWERVE_SUBSYSTEM = `import static org.wpilib.units.Units.MetersPerSecond;
import static org.wpilib.units.Units.RadiansPerSecond;

import com.ctre.phoenix6.Utils;
import com.ctre.phoenix6.swerve.SwerveDrivetrainConstants;
import com.ctre.phoenix6.swerve.SwerveModule.DriveRequestType;
import com.ctre.phoenix6.swerve.SwerveModuleConstants;
import com.ctre.phoenix6.swerve.SwerveRequest;
import com.pathplanner.lib.auto.AutoBuilder;
import com.pathplanner.lib.config.PIDConstants;
import com.pathplanner.lib.config.RobotConfig;
import com.pathplanner.lib.controllers.PPHolonomicDriveController;
import com.pathplanner.lib.path.PathConstraints;
import com.pathplanner.lib.path.PathPlannerPath;
import com.pathplanner.lib.pathfinding.Pathfinding;
import com.pathplanner.lib.trajectory.PathPlannerTrajectoryState;
import com.pathplanner.lib.util.FlippingUtil;
import dev.doglog.DogLog;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;
import org.redtierobotics.lib.subsystem.Subsystem;
import org.redtierobotics.lib.subsystem.statemachine.State;
import org.wpilib.command2.Command;
import org.wpilib.driverstation.Alliance;
import org.wpilib.driverstation.MatchState;
import org.wpilib.driverstation.RobotState;
import org.wpilib.driverstation.XboxController;
import org.wpilib.math.geometry.Pose2d;
import org.wpilib.math.geometry.Rotation2d;
import org.wpilib.math.kinematics.ChassisVelocities;
import org.wpilib.system.Notifier;
import org.wpilib.system.RobotController;
import org.wpilib.units.measure.AngularVelocity;
import org.wpilib.units.measure.LinearVelocity;

/**
 * CTRE's {@link TunerSwerveDrivetrain} as a subsystem with substates. PathPlanner follows the paths. Its commands run inside
 * the substates, without a command scheduler.
 *
 * <p>Robot code can use everything that CTRE's drivetrain has, such as {@code seedFieldCentric()}, {@code resetPose(pose)}
 * and {@code addVisionMeasurement(pose, timestamp)}.
 */
public final class SwerveSubsystem extends TunerSwerveDrivetrain implements Subsystem {
	private static final double LOOP_SECONDS = 0.02;
	private static final double SIMULATION_SECONDS = 0.004; // faster than the loop, so that the gains behave as on the robot
	private static final double PATHFINDING_METERS = 0.5; // PathPlanner looks for no way to a point that is closer
	private static final double STILL_METERS_PER_SECOND = 0.1;

	private static final double[] NO_FORCES = {};

	/**
	 * How paths and points are followed.
	 *
	 * @param positionGain meters per second for each meter that the robot is off
	 * @param rotationGain radians per second for each radian that the robot is off
	 * @param pointTolerance how close to a point counts as there, in meters
	 * @param headingTolerance how close to its heading counts as there
	 */
	public record Following(double positionGain, double rotationGain, double pointTolerance, Rotation2d headingTolerance) {}

	private final String key;
	private final LinearVelocity fullSpeed;
	private final Following following;
	private final PPHolonomicDriveController controller;
	private final SwerveRequest.ApplyRobotVelocity velocityRequest = new SwerveRequest.ApplyRobotVelocity();
	private final Map<String, State> substates = new LinkedHashMap<>();
	private boolean knowsForward;
	private Notifier simulation; // null on a real robot

	public SwerveSubsystem(
			String key,
			LinearVelocity fullSpeed,
			Following following,
			SwerveDrivetrainConstants constants,
			SwerveModuleConstants<?, ?, ?>... modules) {
		super(constants, modules);
		this.key = key;
		this.fullSpeed = fullSpeed;
		this.following = following;
		controller = new PPHolonomicDriveController(
				new PIDConstants(following.positionGain(), 0, 0), new PIDConstants(following.rotationGain(), 0, 0));
		if (Utils.isSimulation()) {
			simulate();
		}
	}

	/* ---- Substates ---- */
	/** Adds a substate that {@link #getSubstate} and {@link #getSubstates} return. */
	public void addSubstate(State substate) {
		addSubstate(substate.getName(), substate);
	}

	/** Adds a substate under a name of its own, such as one from robot code. */
	public void addSubstate(String name, State substate) {
		if (substates.putIfAbsent(name, substate) != null) {
			throw new IllegalArgumentException(key + " already has a substate named " + name);
		}
	}

	public State getSubstate(String name) {
		State substate = substates.get(name);
		if (substate == null) {
			throw new IllegalArgumentException(key + " has no substate named " + name + ", only " + substates.keySet());
		}
		return substate;
	}

	/** All substates, to register the drive with a state machine. */
	public Set<State> getSubstates() {
		return new LinkedHashSet<>(substates.values());
	}

	/** Whether the drive has reached the end of the path or the point of this substate since it was entered. */
	public boolean isFinished(String name) {
		return ((EndingState) getSubstate(name)).isFinished();
	}

	/**
	 * The left stick moves the robot, the right stick turns it.
	 *
	 * @param fieldCentric whether forward is away from the driver, instead of where the robot faces
	 * @param speed part of the full speed, from 0 to 1
	 * @param deadband part of that speed below which the robot stands still, from 0 to 1
	 */
	public State drive(String name, int controllerPort, boolean fieldCentric, double speed, AngularVelocity turnRate, double deadband) {
		XboxController sticks = new XboxController(controllerPort);
		double maxSpeed = fullSpeed.in(MetersPerSecond) * speed;
		double maxTurnRate = turnRate.in(RadiansPerSecond);
		var fieldRequest = new SwerveRequest.FieldCentric()
				.withDeadband(maxSpeed * deadband)
				.withRotationalDeadband(maxTurnRate * deadband)
				.withDriveRequestType(DriveRequestType.OpenLoopVoltage);
		var robotRequest = new SwerveRequest.RobotCentric()
				.withDeadband(maxSpeed * deadband)
				.withRotationalDeadband(maxTurnRate * deadband)
				.withDriveRequestType(DriveRequestType.OpenLoopVoltage);
		return new RequestState(name, () -> {
			// Forward and left are positive on the field, but negative on the sticks.
			double x = -sticks.getLeftY() * maxSpeed;
			double y = -sticks.getLeftX() * maxSpeed;
			double turn = -sticks.getRightX() * maxTurnRate;
			return fieldCentric
					? fieldRequest.withVelocityX(x).withVelocityY(y).withRotationalRate(turn)
					: robotRequest.withVelocityX(x).withVelocityY(y).withRotationalRate(turn);
		});
	}

	/** Turns the wheels into an X, so that the robot is hard to push. */
	public State lockWheels(String name) {
		var request = new SwerveRequest.SwerveDriveBrake();
		return new RequestState(name, () -> request);
	}

	/** Gives the motors no output. */
	public State idle(String name) {
		var request = new SwerveRequest.Idle();
		return new RequestState(name, () -> request);
	}

	/**
	 * Follows a path from {@code deploy/pathplanner/paths} to its end, then stands still.
	 *
	 * @param mirrorForRed whether the path is mirrored for the red alliance
	 * @param startsHere whether the robot stands at the start of the path, and takes that as its position
	 */
	public State followPath(String name, String pathName, boolean mirrorForRed, boolean startsHere) {
		return new PathState(name, pathName, mirrorForRed, startsHere);
	}

	/**
	 * Drives to a point on the field, around the obstacles that PathPlanner knows, and stays there.
	 *
	 * @param mirrorForRed whether the point is mirrored for the red alliance
	 */
	public State goToPoint(String name, Pose2d point, boolean mirrorForRed, PathConstraints limits) {
		return new PointState(name, point, mirrorForRed, limits);
	}

	private abstract class DriveState implements State {
		private final String name;

		DriveState(String name) {
			this.name = name;
		}

		@Override
		public Subsystem getSubsystem() {
			return SwerveSubsystem.this;
		}

		@Override
		public String getName() {
			return name;
		}
	}

	/** Asks for the same thing in every loop. */
	private final class RequestState extends DriveState {
		private final Supplier<SwerveRequest> request;

		RequestState(String name, Supplier<SwerveRequest> request) {
			super(name);
			this.request = request;
		}

		@Override
		public void onEnter(Subsystem subsystem) {
			setControl(request.get());
		}

		@Override
		public void periodic(Subsystem subsystem) {
			setControl(request.get());
		}
	}

	/** Runs commands of PathPlanner, one at a time. */
	private abstract class EndingState extends DriveState {
		private Command command; // null when none is running

		EndingState(String name) {
			super(name);
		}

		abstract boolean isFinished();

		final boolean isRunning() {
			return command != null;
		}

		final void start(Command next) {
			command = next;
			command.initialize();
		}

		@Override
		public void periodic(Subsystem subsystem) {
			if (command == null) {
				return;
			}
			command.execute();
			if (command.isFinished()) {
				command.end(false);
				command = null;
			}
		}

		@Override
		public void onExit(Subsystem subsystem) {
			if (command != null) {
				command.end(true);
				command = null;
			}
		}
	}

	private final class PathState extends EndingState {
		private final PathPlannerPath path;
		private final Pose2d start; // null unless the robot stands there
		private final Command follow;
		private boolean finished;

		PathState(String name, String pathName, boolean mirrorForRed, boolean startsHere) {
			super(name);
			configurePathPlanner();
			path = readPath(pathName);
			path.preventFlipping |= !mirrorForRed;
			start = startsHere ? path.getStartingHolonomicPose().orElseThrow(() -> new IllegalStateException(
					key + ": the path " + pathName + " has no starting rotation, so the robot cannot start there")) : null;
			follow = AutoBuilder.followPath(path);
		}

		@Override
		public void onEnter(Subsystem subsystem) {
			finished = false;
			if (start != null) {
				resetPose(AutoBuilder.shouldFlip() && !path.preventFlipping ? FlippingUtil.flipFieldPose(start) : start);
			}
			start(follow);
		}

		@Override
		public void periodic(Subsystem subsystem) {
			super.periodic(subsystem);
			if (!isRunning()) {
				finished = true;
				driveAt(new ChassisVelocities()); // also after a path that ends in motion, if nothing follows it
			}
		}

		@Override
		boolean isFinished() {
			return finished;
		}
	}

	/** PathPlanner finds the way until the robot is near. Then its controller leads to the point. */
	private final class PointState extends EndingState {
		private final Pose2d point;
		private final boolean mirrorForRed;
		private final PathConstraints limits;
		private Pose2d target;

		PointState(String name, Pose2d point, boolean mirrorForRed, PathConstraints limits) {
			super(name);
			this.point = point;
			this.mirrorForRed = mirrorForRed;
			this.limits = limits;
			configurePathPlanner();
			Pathfinding.ensureInitialized(); // takes a moment, so not in a match
		}

		@Override
		public void onEnter(Subsystem subsystem) {
			target = mirrorForRed && AutoBuilder.shouldFlip() ? FlippingUtil.flipFieldPose(point) : point;
			controller.reset(getState().Pose, getState().Velocity);
			if (distance() >= PATHFINDING_METERS) {
				start(AutoBuilder.pathfindToPose(target, limits));
			}
		}

		@Override
		public void periodic(Subsystem subsystem) {
			super.periodic(subsystem);
			if (!isRunning()) {
				hold();
			}
		}

		/** Drives the last part straight, only as fast as the robot can still stop. Then it holds the point. */
		private void hold() {
			var goal = new PathPlannerTrajectoryState();
			goal.pose = target;
			ChassisVelocities velocity = controller.calculateRobotRelativeSpeeds(getState().Pose, goal);
			double maxSpeed = Math.min(limits.maxVelocityMPS(), Math.sqrt(2 * limits.maxAccelerationMPSSq() * distance()));
			double scale = Math.min(1, maxSpeed / Math.max(1e-6, Math.hypot(velocity.vx, velocity.vy)));
			double maxTurnRate = limits.maxAngularVelocityRadPerSec();
			driveAt(new ChassisVelocities(
					velocity.vx * scale, velocity.vy * scale, Math.clamp(velocity.omega, -maxTurnRate, maxTurnRate)));
		}

		private double distance() {
			return getState().Pose.getTranslation().getDistance(target.getTranslation());
		}

		@Override
		boolean isFinished() {
			if (target == null) {
				return false; // it has not begun
			}
			ChassisVelocities velocity = getState().Velocity;
			return !isRunning()
					&& Math.hypot(velocity.vx, velocity.vy) <= STILL_METERS_PER_SECOND
					&& distance() <= following.pointTolerance()
					&& Math.abs(target.getRotation().minus(getState().Pose.getRotation()).getRadians())
							<= following.headingTolerance().getRadians();
		}
	}

	/* ---- PathPlanner ---- */
	/** Reads the robot settings of PathPlanner. Called for each path and point, so a drive without them needs no settings. */
	private void configurePathPlanner() {
		if (AutoBuilder.isConfigured()) {
			return;
		}
		RobotConfig config;
		try {
			config = RobotConfig.fromGUISettings();
		} catch (Exception error) {
			throw new IllegalStateException(
					key + " cannot read deploy/pathplanner/settings.json. Enter the robot settings in PathPlanner.", error);
		}
		AutoBuilder.configure(
				() -> getState().Pose,
				this::resetPose,
				() -> getState().Velocity,
				(velocity, feedforwards) -> setControl(velocityRequest
						.withVelocity(velocity.discretize(LOOP_SECONDS))
						.withWheelForceFeedforwardsX(feedforwards.robotRelativeForcesXNewtons())
						.withWheelForceFeedforwardsY(feedforwards.robotRelativeForcesYNewtons())),
				controller,
				config,
				() -> MatchState.getAlliance().orElse(Alliance.BLUE) == Alliance.RED);
	}

	private void driveAt(ChassisVelocities velocity) {
		setControl(velocityRequest
				.withVelocity(velocity.discretize(LOOP_SECONDS))
				.withWheelForceFeedforwardsX(NO_FORCES)
				.withWheelForceFeedforwardsY(NO_FORCES));
	}

	private PathPlannerPath readPath(String pathName) {
		try {
			PathPlannerPath.clearCache(); // so that two substates with the same path can mirror it differently
			return PathPlannerPath.fromPathFile(pathName);
		} catch (Exception error) {
			throw new IllegalStateException(key + " cannot read deploy/pathplanner/paths/" + pathName + ".path", error);
		}
	}

	/* ---- In every loop ---- */
	@Override
	public String getKey() {
		return key;
	}

	/** Tells the drivetrain which way the driver looks. That does not change while the robot is enabled. */
	@Override
	public void periodic() {
		if (knowsForward && RobotState.isEnabled()) {
			return;
		}
		MatchState.getAlliance().ifPresent(alliance -> {
			setOperatorForwardDirection(alliance == Alliance.RED ? Rotation2d.PI : Rotation2d.ZERO);
			knowsForward = true;
		});
	}

	@Override
	public void log() {
		var state = getState();
		DogLog.log(key + "/Pose", state.Pose);
		DogLog.log(key + "/Velocity", state.Velocity);
		DogLog.log(key + "/ModuleVelocities", state.ModuleVelocities);
		DogLog.log(key + "/ModuleTargets", state.ModuleTargets);
	}

	private void simulate() {
		double[] last = {Utils.getCurrentTimeSeconds()};
		simulation = new Notifier(() -> {
			double now = Utils.getCurrentTimeSeconds();
			updateSimState(now - last[0], RobotController.getBatteryVoltage());
			last[0] = now;
		});
		simulation.startPeriodic(SIMULATION_SECONDS);
	}

	@Override
	public void close() {
		if (simulation != null) {
			simulation.close();
		}
		super.close();
	}
}
`;
